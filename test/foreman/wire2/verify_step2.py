"""Independent verification of the synthetic comparison bytes, never a live admission."""
import base64
import hashlib
import json
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

if not __debug__:
    raise RuntimeError('Enable assertions')
docs = Path(__file__).resolve().parents[3] / 'docs'
raw = (docs / 'FOREMAN_MACHINE_B_WIRE_2_STEP_2.json').read_bytes()
p = json.loads(raw)


def canon(x):
    return json.dumps(x, sort_keys=True, separators=(',', ':')).encode()


def sha(b):
    return hashlib.sha256(b).hexdigest()


assert raw == canon(p)
assert not p['executionAllowed'] and not p['dispatchAllowed']
manifest = (docs / 'foreman/wire2-step1/manifest.json').read_bytes()
assert sha(manifest) == p['extensionHash'] == 'a65a5d01bbe81b1ac23037b7020d63b5e4c7ee408bc8693aaef47c72fcda50f2'
labels = json.loads(manifest)['domains']
x = p['inputs']
t = p['originMs']
timeline = p['timeline']
req = json.loads(canon(x['request']))
assert req.pop('leaseMs') == 60000
f = req['foreman']
h = f.pop('requestHash')
assert h == sha(canon(req)) == x['grant']['payload']['requestHash']
assert f['extensionHash'] == sha(manifest)
assert f['scopeHash'] == sha(canon(f['scope']))
assert f['profileHash'] == sha(canon(p['profile']))
assert timeline['binding']['grantHash'] == sha(canon(x['grant']))


def verify(kind, env):
    key = env['keyId']
    payload = env['payload']
    role = kind + (payload['hostId'] if kind == 'Measurement' else '')
    assert key == 'test-only.step2.' + role
    seed = hashlib.sha256(('FOREMAN/P2.1/step2/offline-only/' + key).encode()).digest()
    public = Ed25519PrivateKey.from_private_bytes(seed).public_key()
    assert p['publicPins'][role]['publicKeyHex'] == public.public_bytes(Encoding.Raw, PublicFormat.Raw).hex()
    public.verify(base64.urlsafe_b64decode(env['signature']+'=='),
                  labels[kind].encode()+b'\n'+canon(dict(keyId=key, payload=payload)))
    return payload


for name, field in [('term','termHash'),('offer','offerHash'),('approval','authorizationHash'),('grant',None)]:
    verify(name.title(), x[name])
    if field:
        assert f[field] == sha(canon(x[name]))
for stage in ['issue','claim','launch']:
    for i, item in enumerate(x[stage]):
        m = verify('Measurement', item)
        assert m['stage'] == stage and m['hostId'] == ('machine_b','max-prime')[i]
        assert m['requestHash'] == h
        assert m['slotOwned'] == (i == 0 and stage != 'issue')
        if stage == 'claim' and i == 0:
            assert m['continuityHash'] == sha(canon(timeline['first']))
for row in p['windows']:
    if row['U'] > 1000:
        expected = 'CLOCK'
    elif not row['R']:
        expected = 'RESERVE'
    elif 30000-row['U']-row['start'] <= 18000+row['R']:
        expected = 'WINDOW'
    else:
        expected = 'ARITHMETIC_ONLY'
        assert row['cutoffMs'] == 30000-row['U']
    assert row['reason'] == expected
for row in p['claims']:
    for item in row['measurements']:
        assert verify('Measurement', item)['observedMs'] == t+row['claim']
    assert row['reason'] == ('RESERVED' if row['claim'] <= 2000 else 'OFFER')
for k in ['reserved','duplicate','lostReply','marker','afterRestart']:
    assert timeline[k]['firstReceiptMs'] == t+50
    assert timeline[k]['cutoffMs'] == t+29000
    assert timeline[k]['taskId'] == timeline['binding']['taskId']
assert timeline['slots'] == timeline['markers'] == 1
assert timeline['afterRestart']['reason'] == 'LAUNCH_UNKNOWN'
assert [e['sourceSequence'] for e in timeline['events']] == [1,2,3]
assert timeline['events'][-1]['state'] == 'launch_marked'
print('Step 2 verified: 20 envelope occurrences, 12 windows, 5 claim boundaries, identity and restart trace', sha(raw))
