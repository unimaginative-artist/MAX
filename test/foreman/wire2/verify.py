"""Independent P2.1 Step 1 byte and signature comparison. No runner or network."""
import base64
import hashlib
import hmac
import json
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

root = Path(__file__).resolve().parents[3] / 'docs' / 'foreman' / 'wire2-step1'
if not __debug__:
    raise RuntimeError('Assertions must be enabled')


def canon(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def H(obj):
    return sha(canon(obj))


def D(label, obj):
    return sha(b'FOREMAN-' + label.encode() + b'-v1\n' + canon(obj))


def load(name):
    raw = (root / name).read_bytes()
    obj = json.loads(raw)
    assert raw == canon(obj)
    return obj


index = load('checkpoint.json')
assert index['extensionHash'] is None
for row in index['files']:
    assert row['path'] in ('manifest.json', 'examples.json', 'malformed.json')
    data = canon(load(row['path']))
    assert len(data) == row['bytes'] and sha(data) == row['sha256']
manifest = load('manifest.json')
packet = load('examples.json')
assert H(manifest) == index['manifestCandidate'] == packet['candidateHash']
assert packet['executionAllowed'] is False and packet['dispatchAllowed'] is False
labels = set()
envelopes = []


def visit(x):
    if isinstance(x, list):
        for item in x:
            visit(item)
    if not isinstance(x, dict):
        return
    if 'payload' in x and 'signature' in x:
        assert set(x) == {'keyId', 'payload', 'signature'}
        pin = packet['keys'][x['keyId']]
        assert pin['keyId'] == x['keyId'] and x['keyId'].startswith('test-only.')
        key = Ed25519PublicKey.from_public_bytes(bytes.fromhex(pin['publicKeyHex']))
        sig = base64.urlsafe_b64decode(x['signature'] + '==')
        assert base64.urlsafe_b64encode(sig).rstrip(b'=').decode() == x['signature']
        label = manifest['domains'][pin['type']]
        key.verify(sig, label.encode() + b'\n' + canon(dict(keyId=x['keyId'], payload=x['payload'])))
        labels.add(label)
        envelopes.append(x)
    for value in x.values():
        visit(value)


visit(packet)
registry = (root.parents[1] / 'FOREMAN_MACHINE_B_PHASE_6_REGISTRY_P2.md').read_text(encoding='utf-8')
assert labels == {line.split(' | ')[0][2:] for line in registry.splitlines() if line.startswith('| FOREMAN-')}
assert len(labels) == 15
for name, rec in packet['records'].items():
    req = json.loads(canon(rec['request']))
    assert req.pop('leaseMs') == 60000
    f = req['foreman']
    request_hash = f.pop('requestHash')
    assert request_hash == H(req) == rec['grant']['payload']['requestHash']
    assert H(f['scope']) == f['scopeHash']
    assert f['extensionHash'] == H(manifest)
    assert base64.urlsafe_b64encode(canon(rec['grant'])).rstrip(b'=').decode() == rec['authorityHeader']
    for field, link in [('term','term'), ('offer','offer'), ('approval','authorization'), ('pair','stagedPair'), ('profile','profile')]:
        assert H(rec[field]) == f[link+'Hash'] == rec['grant']['payload'][link+'Hash']
    detail = rec.get('detail', rec.get('failureDetail'))
    history = detail['history']
    binding = history['binding']
    assert binding['grantHash'] == H(rec['grant'])
    assert binding['requestHash'] == request_hash
    assert len(binding) == 19
    events = history['events']
    assert [ev['sourceSequence'] for ev in events] == list(range(1,len(events)+1))
    assert detail['timing']['measurementHashes'] == list(map(H,detail['measurements']))
    assert detail['measurements'][2]['payload']['continuityHash'] == H(rec['claimContinuity'])
    if 'receipt' in detail:
        r = detail['receipt']
        result = r['result']
        e = result['foremanEvidence']
        witness = detail['witness']['payload']
        seal = e['workerSeal']['payload']
        assert len(detail['measurements']) == 8
        assert witness['timingHash'] == H(detail['timing'])
        assert witness['historyHash'] == D('history',history)
        assert witness['bindingHash'] == H(binding)
        assert H(detail['witness']) == e['witnessHash'] == seal['witnessHash']
        obs = rec['observation']
        for k, v in obs.items():
            if k not in ('bindingHash','artifacts'):
                assert v == e[k]
        assert obs['bindingHash'] == H(binding)
        for k, a in e['artifacts'].items():
            raw = base64.b64decode(a['data'], validate=True)
            assert sha(raw) == a['sha256'] and len(raw) == a['byteCount']
            assert obs['artifacts'][k] == dict(sha256=sha(raw), byteCount=len(raw))
            if k == 'input':
                assert sha(raw) == f['scope']['inputs'][0]['sha256'] and len(raw) == 146
            else:
                assert raw == result[k].encode()
        assert D('observation',obs) == witness['observationHash']
        core = json.loads(canon(result))
        del core['foremanEvidence']['workerSeal']
        assert D('result-core',core) == seal['resultCoreHash']
        assert H(result) == r['resultHash']
        msg = canon({k:r[k] for k in 'taskId workerId kind resultHash verifiedAt promotionBundle'.split()})
        mac_key = hashlib.sha256(b'FOREMAN/P2.1/step1/offline-only/receipt').digest()
        assert hmac.compare_digest(r['signature'], hmac.digest(mac_key,msg,'sha256').hex())
        decision = (rec['delivery'] if 'delivery' in rec else rec)['decisionEnvelope']
        assert decision['payload']['receiptHash'] == H(r)
        assert decision['payload']['evidenceHash'] == H(e)
        if name == 'crashAfterFlush':
            assert 'delivery' not in rec and 'persistence' not in rec and 'ack' not in rec
        else:
            proof = rec['delivery']['commitProofEnvelope']
            ack = rec['ack']['payload']
            storage = rec['persistence']['payload']
            assert H(proof) == storage['commitProofHash'] == ack['commitProofHash']
            assert H(decision) == proof['payload']['decisionEnvelopeHash'] == ack['decisionEnvelopeHash']
            assert all(storage[k] == proof['payload'][k] for k in ['bindingHash','transactionId','journalId','journalSequence'])
            assert storage['durableUpperMs'] - witness['stoppedMs'] == rec['expected']['closeoutMs']
            assert H(rec['ack']) == rec['expected']['ackHash']
    else:
        seal = detail['failureSeal']['payload']
        assert seal['resultCoreHash'] is None
        if name == 'denial':
            assert H(detail['noLaunch']) == seal['noLaunchHash']
        else:
            assert rec['recovery']['payload']['priorSealHash'] == H(detail['failureSeal'])
            assert seal['terminalStatus'] is None and seal['disposition'] == 'outcome_unknown'
    assert seal['count'] == seal['lastSequence'] == len(events)
    assert seal['historyHash'] == D('history',history)
    assert seal['bindingHash'] == H(binding)
    assert seal['timingHash'] == H(detail['timing'])
print('Verified',len(envelopes),'envelopes across',len(labels),'domains and',len(packet['records']),'examples')
print('Manifest candidate', H(manifest))
print('Checkpoint', H(index))
