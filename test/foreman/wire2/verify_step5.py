"""Offline second implementation of example verification, without the Node signer."""
from verify_step4 import docs, canon, H, sha, v, t, json, base64, Ed25519PrivateKey

raw = (docs/'FOREMAN_MACHINE_B_WIRE_2_STEP_5.json').read_bytes()
packet = json.loads(raw)
assert canon(packet)==raw and packet['step4Hash']==H(v)
assert packet['extensionHash']==v['extensionHash']
assert packet['records'].keys()==v['records'].keys()
assert packet['executionAllowed'] is packet['dispatchAllowed'] is False
assert packet['mirroredMs']==t+2600 and packet['simulatedAckStoredMs']==t+2700 and packet['replayMs']==t+31000
kid='test-only.step5.Ack'
key=Ed25519PrivateKey.from_private_bytes(bytes.fromhex(sha(('FOREMAN/P2.1/step5/offline-only/'+kid).encode())))
ids=set()
for verdict,r in packet['records'].items():
    d=r['delivery']
    assert d==v['records'][verdict]['delivery']
    b=d['binding']
    links=dict(bindingHash=H(b),decisionEnvelopeHash=H(d['decisionEnvelope']),commitProofHash=H(d['commitProofEnvelope']))
    assert links==r['links']
    assert r['pin']==dict(type='Ack',purpose='mirror',worker='machine_b',keyId=kid,pair=b['stagedPairHash'],
        revoked=False,until=t+40000,publicKeyHex=key.public_key().public_bytes_raw().hex(),**{'from':t})
    data=base64.urlsafe_b64decode(r['ackBase64url']+'==')
    assert base64.urlsafe_b64encode(data).rstrip(b'=').decode()==r['ackBase64url']
    assert sha(data)==r['ackHash'] and len(data)<=16384
    payload=dict(links,workerId=b['workerId'],taskId=b['taskId'],leaseEpoch=b['leaseEpoch'],
        mirroredMs=t+2600,ackId='offline.ack.'+H(links))
    ids.add(payload['ackId'])
    unsigned=dict(payload=payload,keyId=kid)
    msg=b'FOREMAN-mirror-ack-v1\n'+canon(unsigned)
    sig=key.sign(msg)
    key.public_key().verify(sig,msg)
    assert data==canon(dict(unsigned,signature=base64.urlsafe_b64encode(sig).rstrip(b'=').decode()))
    assert r['before']==dict(events=7,mirrors=0,acknowledgements=0,signatures=0,conflicts=0)
    assert r['after']==r['stored']==dict(r['before'],mirrors=1,signatures=1,acknowledgements=1)
    assert r['initial']=='LOST_REPLY' and r['replay']==('REPLAY' if verdict=='accepted' else 'REJECTED')
    print(verdict,len(data),sha(data))
assert len(ids)==2
print('Step 5',len(raw),sha(raw))
