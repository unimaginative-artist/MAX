"""Independent offline comparison of A's irreversible-spend traces. No sender."""
from pathlib import Path
import base64
import hashlib
import json
import sqlite3
import tempfile
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

if not __debug__:
    raise RuntimeError('Enable assertions')


def canon(x):
    return json.dumps(x, sort_keys=True, separators=(',', ':')).encode()


def H(x):
    return hashlib.sha256(canon(x)).hexdigest()


here = Path(__file__).resolve().parent
raw = (here / 'step2.a.json').read_bytes()
a = json.loads(raw)
assert raw == canon(a) and len(raw) == 13753
assert H(a) == 'dfb6b979e63bee2d81f6cea65210a444472ad794dcbf5055683b461592484664'
b = json.loads((here.parents[2] / 'docs/FOREMAN_MACHINE_B_WIRE_2_STEP_2.json').read_bytes())
assert H(b) == a['peerHash'] == '069bb6268bfdf4f1e0d255ed956e4a076e517cd52d45083559e0828affb76cb2'
for key in ('originMs','extensionHash','dispatchAllowed','executionAllowed','windows'):
    assert a[key] == b[key]
assert a['worker'] == b['timeline']
x = b['inputs']
req = json.loads(canon(x['request']))
assert req.pop('leaseMs') == 60000
f = req['foreman']
request_hash = f.pop('requestHash')
assert H(req) == request_hash
assert a['claims'] == [dict(claim=c['claim'],reason=c['reason'],measurementHashes=list(map(H,c['measurements']))) for c in b['claims']]
approval = x['approval']
auth = approval['payload']['authorizationId']
assert H(approval) == f['authorizationHash']
assert H(x['term']) == f['termHash']
cutoff = min(x['term']['payload']['expiresMs'], b['originMs']+60000) - 1000


def grant():
    fields = {k:v for k,v in f.items() if k not in ('scope','policy','parentId')}
    fields.update(requestHash=request_hash, taskId=None, grantSequence=1,
                  issuedAt='2031-01-01T00:00:00.000Z', authorityExpiresAt='2031-01-01T00:00:30.000Z',
                  workerExpiresAt='2031-01-01T00:01:00.000Z')
    key = 'test-only.step2.Grant'
    seed = hashlib.sha256(('FOREMAN/P2.1/step2/offline-only/'+key).encode()).digest()
    msg = dict(keyId=key,payload=fields)
    signature = Ed25519PrivateKey.from_private_bytes(seed).sign(b'FOREMAN-authority-v2\n'+canon(msg))
    return dict(msg,signature=base64.urlsafe_b64encode(signature).rstrip(b'=').decode())


assert grant() == x['grant']
assert a['framing'] == dict(requestBytes=len(canon(x['request'])), authorityBytes=len(canon(grant())),
                            authorityCharacters=len(base64.urlsafe_b64encode(canon(grant())).rstrip(b'=')))
retained = dict(approval=approval,term=x['term'],grant=grant(),measurementHashes=list(map(H,x['issue'])),
                cutoffMs=cutoff,requestHash=request_hash)
assert a['retained'] == retained


def open_db(path):
    db = sqlite3.connect(path,timeout=10)
    db.executescript("""
      CREATE TABLE IF NOT EXISTS intent(auth TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS spent(auth TEXT PRIMARY KEY, original BLOB);
      CREATE TABLE IF NOT EXISTS fences(auth TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS seen(auth TEXT PRIMARY KEY, outcome TEXT);
    """)
    return db


def attempt(db, case, barrier=None):
    if barrier:
        barrier.wait(timeout=10)
    with db:
        if not db.execute('INSERT OR IGNORE INTO intent VALUES(?)',(auth,)).rowcount:
            return 'LOOKUP_ONLY'
    if case == 'afterIntent':
        return 'FENCED'
    original = dict(retained,grant=grant())
    try:
        with db:
            db.execute('INSERT INTO spent VALUES(?,?)',(auth,canon(original)))
            if case == 'abort':
                raise sqlite3.IntegrityError('injected')
    except sqlite3.IntegrityError:
        assert case == 'abort'
        return 'FENCED'
    if case == 'beforeSend':
        return 'SEND_UNKNOWN'
    with db:
        db.execute('INSERT INTO fences VALUES(?)',(auth,))
    if case == 'afterSendMark':
        return 'SEND_UNKNOWN'
    result = {'ack':'simulated_ack','lookupMiss':'miss','ambiguous':'unknown'}[case]
    with db:
        db.execute('INSERT INTO seen VALUES(?,?)',(auth,result))
    return 'SIMULATED_ACK' if case == 'ack' else 'SEND_UNKNOWN'


def snapshot(db):
    counts = [db.execute('SELECT count(*) FROM '+table).fetchone()[0] for table in ('intent','spent','fences','seen')]
    intent,spent,fenced,seen = counts
    assert intent == 1 and intent >= spent >= fenced >= seen
    trace = ['intent_frozen']
    if spent:
        assert db.execute('SELECT original FROM spent').fetchone()[0] == canon(retained)
        trace.append('grant_and_spend_committed')
    if fenced:
        trace.append('send_fenced')
    outcome = 'unknown' if fenced else None
    if seen:
        outcome = db.execute('SELECT outcome FROM seen').fetchone()[0]
        trace.extend(['simulated_submission',outcome])
    ack = outcome == 'simulated_ack'
    return dict(authorizationConsumed=True,completions=0,cutoffMs=cutoff if spent else None,
                dispatchAllowed=False,executionAllowed=False,grantHash=H(grant()) if spent else None,
                grants=spent,lookupOnly=True,outcome=outcome,phase='spent' if spent else 'fenced',
                profile=None if not spent or ack else ('M' if fenced else 'U'),
                reason='SIMULATED_ACK' if ack else 'SEND_UNKNOWN' if spent else 'FENCED',
                sendFences=fenced,submissions=seen,synthetic=True,trace=trace)


with tempfile.TemporaryDirectory(prefix='wire2-compare-') as tmp:
    for case in ['ack','afterIntent','beforeSend','afterSendMark','ambiguous','lookupMiss','abort']:
        path = Path(tmp)/case
        db = open_db(path)
        first = attempt(db,case)
        before = snapshot(db)
        db.close()
        db = open_db(path)
        retry = attempt(db,'ack')
        after = snapshot(db)
        db.close()
        assert dict(first=first,initial=before,retry=retry,afterRestart=after) == a['scenarios']['afterIntent' if case=='abort' else case]
    path = Path(tmp)/'race'
    open_db(path).close()
    barrier = Barrier(2)

    def race(_):
        db = open_db(path)
        try:
            return attempt(db,'ack',barrier)
        finally:
            db.close()

    with ThreadPoolExecutor(2) as pool:
        outcomes = sorted(pool.map(race,range(2)))
    db = open_db(path)
    s = snapshot(db)
    db.close()
    assert s == a['scenarios']['ack']['afterRestart']
    assert a['races']['prime'] == dict(outcomes=outcomes,counts=dict(events=0,intents=1,slot=0,spends=s['grants'],sends=s['sendFences']))
print('A reciprocal OK: retained grant, 6 scenarios, injected rollback, reopen, 2 synchronized spenders, worker timeline, 12 windows and 5 claims')
