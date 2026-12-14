"""Reproduce A's publication boundary with B's independent input and disposable SQLite."""
import base64
import json
import sqlite3
import tempfile
from pathlib import Path
from verify_step3 import canon, H, digest, p, docs, verified

a_raw = Path(__file__).with_name('step3.a.json').read_bytes()
a = json.loads(a_raw)
assert canon(a) == a_raw and len(a_raw) == 12855
assert H(a) == '0d836398bebfe409fd572dbc483afae3f53817b9d465fc8186dc2f0918ecf972'
assert a['peerHash'] == H(p) and p['originMs'] == 1924992000000
assert a['extensionHash'] == p['extensionHash'] and a['signatures'] == len(verified) == 111
assert not a['dispatchAllowed'] and not a['executionAllowed'] and a['decisions'] == 0
assert a['records'].keys() == p['records'].keys() == a['publication'].keys()


def count_signatures(v):
    if isinstance(v, dict):
        return int('signature' in v and 'payload' in v) + sum(map(count_signatures,v.values()))
    return sum(map(count_signatures,v)) if isinstance(v,list) else 0


def summary(v):
    b = v['bundle']
    d = b['detail']
    h = d['history']
    r = d.get('receipt')
    core = json.loads(canon(r['result'])) if r else None
    seal = core['foremanEvidence'].pop('workerSeal') if r else d['failureSeal']
    s = seal['payload']
    obs = b['retainedObservation']
    if r:
        e = r['result']['foremanEvidence']
        fields = json.loads((docs/'foreman/wire2-step1/manifest.json').read_bytes())['schema']['definitions']['Process']['required']
        obs = {k:e[k] for k in fields}
        obs.update(bindingHash=H(h['binding']),artifacts={k:{f:item[f] for f in ('byteCount','sha256')} for k,item in e['artifacts'].items()})
        tap = base64.b64decode(e['artifacts']['stdout']['data']).decode()
        assert tap.splitlines() == ['TAP version 13','# Subtest: fixture adds two integers','ok 1 - fixture adds two integers',
            '  ---','  duration_ms: 1.750',"  type: 'test'",'  ...','1..1','# tests 1','# suites 0','# pass 1',
            '# fail 0','# cancelled 0','# skipped 0','# todo 0','# duration_ms 125.5']
    result = dict(bindingHash=H(h['binding']),completions=0,digest=H(b),disposition=s['disposition'],
        events=len(h['events']),evidenceHash=H(e) if r else None,historyHash=digest('history',h),
        noLaunchHash=H(d['noLaunch']) if d.get('noLaunch') else None,observationHash=digest('observation',obs) if obs else None,
        reason=s['reason'],receiptHash=H(r) if r else None,resultCoreHash=digest('result-core',core) if r else None,
        resultHash=H(r['result']) if r else None,sealHash=H(seal),signatures=count_signatures(v),slots=v['slots'],
        timingHash=H(d['timing']),witnessHash=H(d['witness']) if d['witness'] else None)
    if 'later' in v:
        result['later']=dict(auditHash=H(v['later']['audit']),proofHash=H(v['later']['proof']),releaseOnly=True,slots=0)
    return result


def run(path, rec, fault='none'):
    db = sqlite3.connect(path)
    db.executescript("""
        CREATE TABLE log(seq INTEGER PRIMARY KEY, item BLOB);
        CREATE TABLE intent(id INTEGER PRIMARY KEY, signed INTEGER);
        CREATE TABLE objects(h TEXT PRIMARY KEY, item BLOB);
        CREATE TABLE visible(h TEXT PRIMARY KEY);
        CREATE TABLE release(h TEXT PRIMARY KEY);
    """)
    bundle = rec['bundle']
    events = bundle['detail']['history']['events']
    terminal = events[-1]['state'] != 'launch_marked'
    key = H(bundle)
    with db:
        db.executemany('INSERT INTO log VALUES(?,?)',[(e['sourceSequence'],canon(e)) for e in events[:len(events)-int(terminal)]])
        db.execute('INSERT INTO intent VALUES(1,0)')
    if fault != 'intent':
        with db:
            db.execute('UPDATE intent SET signed=1')
        if fault != 'signed':
            with db:
                db.execute('INSERT INTO objects VALUES(?,?)',(key,canon(bundle)))
            if fault != 'flushed':
                try:
                    with db:
                        if terminal:
                            db.execute('INSERT INTO log VALUES(?,?)',(len(events),canon(events[-1])))
                        db.execute('INSERT INTO visible VALUES(?)',(key,))
                        if fault=='abort':
                            db.execute('INSERT INTO visible VALUES(?)',(key,))
                except sqlite3.IntegrityError:
                    assert fault=='abort'
                if fault=='missing':
                    with db:
                        db.execute('DELETE FROM objects')

    def view():
        signed = db.execute('SELECT signed FROM intent').fetchone()[0]
        out = dict(completions=0,signatures=signed,slots=1,reason='INCONSISTENT',receiptVisible=False,visible=False)
        head = db.execute('SELECT h FROM visible').fetchone()
        obj = db.execute('SELECT item FROM objects').fetchone()
        if head and not obj:
            return out
        stored = [json.loads(r[0]) for r in db.execute('SELECT item FROM log ORDER BY seq')]
        out.update(events=len(stored),orphan=bool(obj and not head),reason='PUBLICATION_UNKNOWN')
        if head:
            readback = json.loads(obj[0])
            assert stored==readback['detail']['history']['events'] and H(readback)==head[0]
            released = db.execute('SELECT count(*) FROM release').fetchone()[0]
            out.update(visible=True,digest=head[0],reason='RECOVER',receiptVisible='receipt' in readback['detail'],
                       slots=0 if released else int(rec['status']=='outcome_unknown'))
        return out

    observed = dict(first=view())
    db.close()
    db = sqlite3.connect(path)
    if fault!='missing':
        observed['reopened']=view()
    with db:
        assert not db.execute('INSERT OR IGNORE INTO intent VALUES(1,0)').rowcount
    observed['retry']='INTENT_EXISTS'
    if 'later' in rec:
        for field in ('afterProof','afterReplay'):
            with db:
                inserted=db.execute('INSERT OR IGNORE INTO release VALUES(?)',(H(rec['later']['audit']),)).rowcount
                assert inserted==int(field=='afterProof')
            observed[field]=view()
    db.close()
    return observed


with tempfile.TemporaryDirectory(prefix='p21-reciprocal-') as tmp:
    for name,record in p['records'].items():
        assert summary(record)==a['records'][name],name
        assert run(Path(tmp)/name,record)==a['publication'][name],name
    for mode in ('intent','signed','flushed','abort','missing','none'):
        assert run(Path(tmp)/mode,p['records']['positive'],mode)==a['faults'][mode],mode
print('Reciprocal OK: eight records, 111 signatures, six publication cases, release and replay')
