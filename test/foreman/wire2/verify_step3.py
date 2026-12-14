"""Independent read-only P2.1 synthetic receipt and failure verification."""
import base64
import hashlib
import hmac
import json
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

if not __debug__:
    raise RuntimeError('Assertions required')
docs = Path(__file__).resolve().parents[3]/'docs'
raw = (docs/'FOREMAN_MACHINE_B_WIRE_2_STEP_3.json').read_bytes()
p = json.loads(raw)
manifest = json.loads((docs/'foreman/wire2-step1/manifest.json').read_bytes())
verified = []


def canon(x):
    return json.dumps(x,sort_keys=True,separators=(',',':')).encode()


def sha(b):
    return hashlib.sha256(b).hexdigest()


def H(x):
    return sha(canon(x))


def digest(name,x):
    return sha(('FOREMAN-'+name+'-v1\n').encode()+canon(x))


def verify(kind, env):
    k = env['keyId']
    obj = env['payload']
    stage = 2 if kind in ['Approval','Term','Grant','Offer','Measurement'] else 3
    role = 'Worker' if kind.endswith('Seal') else kind
    if kind=='Measurement':
        role+=obj['hostId']
    assert k==f'test-only.step{stage}.'+role
    seed=hashlib.sha256((f'FOREMAN/P2.1/step{stage}/offline-only/'+k).encode()).digest()
    pub=Ed25519PrivateKey.from_private_bytes(seed).public_key()
    pub.verify(base64.urlsafe_b64decode(env['signature']+'=='),
               manifest['domains'][kind].encode()+b'\n'+canon(dict(keyId=k,payload=obj)))
    verified.append(kind)
    return obj


assert raw==canon(p) and not p['dispatchAllowed'] and not p['executionAllowed']
assert H(manifest)==p['extensionHash']=='a65a5d01bbe81b1ac23037b7020d63b5e4c7ee408bc8693aaef47c72fcda50f2'
assert len(p['records'])==8
for name,rec in p['records'].items():
    bundle=rec['bundle']
    assert rec['digest']==H(bundle)
    d=bundle['detail']
    h=d['history']
    b=h['binding']
    events=h['events']
    assert rec['position']==len(events)
    assert [x['sourceSequence'] for x in events]==list(range(1,len(events)+1))
    assert all(x['elapsedMs']==x['utcMs']-events[0]['utcMs'] for x in events)
    req=json.loads(canon(rec['request']))
    assert req.pop('leaseMs')==60000
    f=req['foreman']
    req_hash=f.pop('requestHash')
    assert H(req)==req_hash==b['requestHash']
    assert H(f['scope'])==f['scopeHash'] and H(p['profile'])==f['profileHash']
    for k,field in [('approval','authorizationHash'),('offer','offerHash'),('term','termHash')]:
        verify(k.title(),rec[k])
        assert H(rec[k])==f[field]
    g=verify('Grant',rec['grant'])
    assert g['requestHash']==req_hash and H(rec['grant'])==b['grantHash']
    t=d['timing']
    assert t['cutoffMs']==b['cutoffMs']==p['originMs']+29000
    assert t['measurementHashes']==list(map(H,d['measurements']))
    ms=[verify('Measurement',m) for m in d['measurements']]
    assert ms[2]['continuityHash']==H(rec['claimContinuity'])
    stages=['issue','claim']+([] if name=='denied' else ['launch'])+['seal']
    assert [(m['stage'],m['hostId']) for m in ms]==[(s,k) for s in stages for k in ['machine_b','max-prime']]
    if name=='positive':
        r=d['receipt']
        result=r['result']
        e=result['foremanEvidence']
        s=verify('SuccessSeal',e['workerSeal'])
        core=json.loads(canon(result))
        del core['foremanEvidence']['workerSeal']
        assert digest('result-core',core)==s['resultCoreHash']
        assert H(result)==r['resultHash']
        signed={k:r[k] for k in 'taskId workerId kind resultHash verifiedAt promotionBundle'.split()}
        key=hashlib.sha256(b'FOREMAN/P2.1/step3/offline-only/receipt').digest()
        assert hmac.compare_digest(r['signature'],hmac.digest(key,canon(signed),'sha256').hex())
        o={k:e[k] for k in manifest['schema']['definitions']['Process']['properties']}
        o.update(bindingHash=H(b),artifacts={})
        for k,item in e['artifacts'].items():
            data=base64.b64decode(item['data'],validate=True)
            assert len(data)==item['byteCount'] and sha(data)==item['sha256']
            o['artifacts'][k]=dict(byteCount=len(data),sha256=sha(data))
            if k=='input':
                assert len(data)==146 and sha(data)==f['scope']['inputs'][0]['sha256']
            else:
                assert data==result[k].encode()
        assert s['witnessHash']==e['witnessHash']
        assert all(e['isolation'].values()) and e['providerCalls']==e['tokens']==e['paidCostMicrousd']==0
        print('Receipt',H(r),'Result',H(result),'Evidence',H(e),'History',s['historyHash'])
    else:
        assert 'receipt' not in d
        s=verify('FailureSeal',d['failureSeal'])
        assert s['resultCoreHash'] is None
        o=bundle['retainedObservation']
        if name=='denied':
            n=verify('NoLaunch',d['noLaunch'])
            assert H(d['noLaunch'])==s['noLaunchHash'] and n['markerAbsent'] and n['lastSequence']==2
            assert n['bindingHash']==H(b) and n['historyHash']==s['historyHash']
        if name=='prefix':
            assert s['terminalStatus'] is None and s['reason']=='RESTART_UNKNOWN'
            later=rec['later']
            audit=verify('Recovery',later['audit'])
            proof=verify('Witness',later['proof'])
            assert audit['proofHash']==H(later['proof']) and audit['priorSealHash']==H(d['failureSeal'])
            assert audit['historyHash']==proof['historyHash']==s['historyHash']
            assert audit['bindingHash']==proof['bindingHash']==H(b)
            assert proof['timingHash']==H(t) and proof['remainingDescendants']==0
            assert proof['stoppedMs']<=proof['observedMs']<=audit['observedMs']
            assert later['unchanged'] and later['slots']==0
    assert s['bindingHash']==H(b) and s['historyHash']==digest('history',h) and s['timingHash']==H(t)
    assert s['count']==s['lastSequence']==len(events)
    assert rec['status']==s['disposition']
    assert rec['slots']==int(name in ('prefix','interrupted'))
    if d['witness']:
        w=verify('Witness',d['witness'])
        assert H(d['witness'])==s['witnessHash']
        assert w['observationHash']==digest('observation',o)
        for k in ('bindingHash','historyHash','timingHash'):
            assert w[k]==s[k]
    else:
        assert s['witnessHash'] is None
print('Step 3',len(verified),'verified envelope occurrences',H(p))
