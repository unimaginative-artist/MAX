"""Independent byte, trust, chronology and position checks on the offline examples."""
import base64
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from verify_step3 import p, docs, json, H, canon, sha

raw4 = (docs/'FOREMAN_MACHINE_B_WIRE_2_STEP_4_R2.json').read_bytes()
v = json.loads(raw4)
old = json.loads((docs/'FOREMAN_MACHINE_B_WIRE_2_STEP_4.json').read_bytes())
peer = (docs.parent/'test/foreman/wire2/step4.a.json').read_bytes()
checkpoint = json.loads(peer)
assert canon(checkpoint)==peer and H(checkpoint)=='d2de9b8837a4e3334c0ea21386137266624afa41eb2201d06fa5eae31ab22308'
assert checkpoint['peerHash']==H(old)=='01f0c28d7a1f1128e8d1f0e5cf4c3e9654f6fc9e215b02245988212276818b73'
assert v == dict(old,build='B-P21-W2-S4-02',records=checkpoint['records'])
assert H(dict(v,build=old['build'])) == checkpoint['correctedPeerCandidateHash']
assert checkpoint['controls']==[dict(id=c['id'],observed=c['expected']) for c in v['controls']]
for name,signatures in dict(intent=0,beforeFlush=1,afterFlush=1,signedCommit=2,storageAbort=3).items():
    f=checkpoint['faults'][name]
    committed=int(name not in ('intent','beforeFlush'))
    assert f['before']==f['after']==dict(intents=1,events=committed,verdicts=committed,
        publicationIntents=committed,credits=0,proofs=0,signatures=signatures)
    assert f['initial']==f['later']==dict(count=0,status='PROOF_MISSING' if signatures>=2 else 'COMMIT_UNKNOWN')
    assert f['retry']=='LOOKUP_ONLY' and f['conflict']=='CONFLICT'
assert raw4 == canon(v) and v['step3Hash'] == H(p)
assert v['extensionHash'] == p['extensionHash']
assert not v['executionAllowed'] and not v['dispatchAllowed']
assert set(v['records']) == {'accepted','rejected'}
detail = p['records']['positive']['bundle']['detail']
b = detail['history']['binding']
r = detail['receipt']
t = p['originMs']
stop = detail['witness']['payload']['stoppedMs']
assert stop == t+1500 and b['cutoffMs'] == t+29000
assert p['profile']['reserveMs'] == 4000
for verdict, record in v['records'].items():
    delivery = record['delivery']
    assert delivery['binding'] == b and len(delivery) == 3
    decision, commit, proof = delivery['decisionEnvelope'],delivery['commitProofEnvelope'],record['persistence']
    for role,env,version in [('Decision',decision,2),('Commit',commit,1),('Persistence',proof,1)]:
        kid = 'test-only.step4.'+role
        pin = record['trust']['pins'][role]
        assert env['keyId'] == kid == pin['keyId'] and pin['type'] == role
        key = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(sha(('FOREMAN/P2.1/step4/offline-only/'+kid).encode())))
        public = key.public_key()
        assert public.public_bytes_raw().hex() == pin['publicKeyHex']
        data = ('FOREMAN-'+role.lower()+'-v'+str(version)+'\n').encode()+canon(dict(keyId=kid,payload=env['payload']))
        public.verify(base64.urlsafe_b64decode(env['signature']+'=='),data)
    d,c,a = [e['payload'] for e in (decision,commit,proof)]
    adm=p['records']['positive']
    assert adm['request']['foreman']['expectedVerifierId']==adm['grant']['payload']['expectedVerifierId']==record['trust']['verifierId']==d['verifierId']=='offline.s2.soma'
    assert d['verifierBuild']==record['trust']['verifierBuild']=='offline.s4'
    journal=checkpoint['journal'][verdict]
    assert journal['before']['credits']==0 and journal['after']==dict(journal['before'],credits=int(verdict=='accepted'))
    assert journal['retry']=='LOOKUP_ONLY' and journal['conflict']=='CONFLICT'
    for stage in ('initial','later'):
        assert journal[stage]==dict(record[stage],count=int(verdict=='accepted'))
    assert d['verdict'] == verdict and d['sourceSequence'] == len(detail['history']['events']) == 7
    assert d['receiptHash'] == H(r) and d['evidenceHash'] == H(r['result']['foremanEvidence'])
    assert all(b[k] == d[k] == c[k] for k in ('missionId','stepId','leaseEpoch'))
    assert all(b[k] == d[k] for k in ('attemptId','taskId','requestHash'))
    assert d['decidedAt'] == '2031-01-01T00:00:02.200Z'
    assert c['decisionEnvelopeHash'] == H(decision) and a['commitProofHash'] == H(commit)
    reply = record['reply']
    tx = reply['transaction']
    assert all(c[k] == a[k] == tx[k] for k in ('bindingHash','journalId','journalSequence','transactionId'))
    assert tx['unique'] and tx['decisionEnvelopeHash'] == H(decision) and tx['commitProofHash'] == H(commit)
    assert a['bindingHash'] == H(b) and a['storageId'] == record['trust']['storageId']
    assert reply['entry'] == dict(sequence=7,persistenceHash=H(proof),commitProofHash=H(commit),persistedMs=t+2450)
    assert a['journalSequence'] == 7 < a['highWaterSequence'] == reply['head'] == 8 < record['laterHead'] == 10
    assert stop <= v['publicationMs'] <= t+2200 <= tx['flushMs'] == c['observedMs'] <= c['durableByMs'] <= reply['entry']['persistedMs'] <= a['durableUpperMs'] <= v['firstReadMs'] < c['cutoffMs'] == b['cutoffMs'] < v['laterReadMs']
    assert a['durableUpperMs'] - stop <= p['profile']['reserveMs']
    for stage,status in [('initial','VERIFIED'),('later','REPLAY')]:
        assert record[stage] == dict(status=status,verdict=verdict,bindingHash=H(b),decisionEnvelopeHash=H(decision),
            commitProofHash=H(commit),persistenceHash=H(proof))
for case in v['controls']:
    if case['id'] in ('reserve-at','reserve-over','N48.02','proof-after'):
        upper = case['options']['proof']['durableUpperMs']
        assert case['expected'] == ('CUTOFF' if upper>=b['cutoffMs'] else
            'RESERVE' if upper-stop>p['profile']['reserveMs'] else 'REPLAY')
print('Step 4 verified six signatures, both records and four timing controls',len(raw4),sha(raw4))
