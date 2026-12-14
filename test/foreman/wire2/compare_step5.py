"""Read-only reciprocal checks against the original matrix and independently recreated Acks."""
from collections import Counter
from pathlib import Path
import re
from verify_step5 import docs, packet, json, H, sha, canon

def load(name,digest):
    raw=Path(__file__).with_name(name).read_bytes()
    obj=json.loads(raw)
    assert raw==json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode() and sha(raw)==digest
    return obj

a=load('step5.a.json','fd833270a12b8e9f81fd910523a0c28b89f43fd1bd4475965105270bc0e2e988')
m=load('step5.matrix.a.json','ef998df8703f2a935df03187b7fd0532b7a4c3de4cde5d2de0378a5bf51e53b7')
assert a['matrixDigest']==sha(Path(__file__).with_name('step5.matrix.a.json').read_bytes()) and a['peerHash']==H(packet)
assert a['build']=='A-P21-W2-S5-01' and not any(a[k] for k in ('executionAllowed','dispatchAllowed','jointAcceptance','phase6Allowed'))
for k in ('extensionHash','step4Hash','mirroredMs','simulatedAckStoredMs','replayMs','documentType'):
    assert a[k]==packet[k]
assert a['records'].keys()==packet['records'].keys()
for verdict,r in packet['records'].items():
    record=a['records'][verdict]
    assert a['pin']==r['pin'] and record['length']==644
    for k in ('links','ackBase64url','ackHash','initial','replay','before','stored','after'):
        assert record[k]==r[k]
    accepted=verdict=='accepted'
    assert record['received']==('ACK' if accepted else 'REJECTED')
    base=dict(count=int(accepted),soma=verdict,dispatch='disabled')
    fresh=dict(base,freshness='fresh',worker='completed')
    views=dict(fresh=dict(fresh,mirror='acknowledged',reason='VERIFIED' if accepted else 'REJECTED',
        nextAction='Keep disabled' if accepted else 'Review rejection'),
        pending=dict(fresh,mirror='pending',reason='ACK_PENDING',nextAction='Look up original acknowledgement'))
    for name,state in [('missing','unknown'),('stale','stale')]:
        views[name]=dict(base,worker='unknown',mirror='unknown',freshness=state,
            reason='TELEMETRY_'+state.upper(),nextAction='Refresh telemetry')
    assert record['views']==views
for phase,mirror in [('none','unknown'),('pending','pending'),('acknowledged','acknowledged')]:
    for row in a['conflicts'][phase].values():
        assert row['view']==dict(count=1,soma='accepted',dispatch='disabled',worker='completed',mirror=mirror,
            freshness='fresh',reason='CONFLICT',nextAction='Review the conflicting record')

frozen=(docs/'FOREMAN_MACHINE_B_PHASE_6_MATRIX_P2.md').read_bytes()
prior=(docs/'FOREMAN_MACHINE_B_WIRE_2_STEP_5_MATRIX.json').read_bytes()
assert sha(frozen)==m['matrixHash']=='f25c42f9c061dcde522bae527047c259e2269e49a05be12f356df0202f5a17cc'
assert sha(prior)==m['peerMatrixHash']=='81331abe27289f7cd6721a96357bcd8fffd12ffb5db7f8c392abb125aad26aad'
def index(rows):
    result={r['id']:r for r in rows}
    assert len(result)==len(rows)==225
    return result
A=index(m['rows'])
B=index(json.loads(prior)['rows'])
ids=set()
for line in frozen.decode().splitlines():
    if not re.match(r'^\| N\d\d\.\d\d ',line): continue
    ident,party,case,reason,profile=[s.strip() for s in line.strip('|').split('|')]
    assert ident not in ids
    ids.add(ident)
    owner,layer=party.split(' / ')
    x,y=A[ident],B[ident]
    for row in (x,y):
        assert (row['owner'],row['layer'],row['variation'],row['profile'])==(owner,layer,case,profile)
    assert x['frozenReason']==y['expected']==reason
    assert x['effectiveReason']==('SEAL' if ident=='N45.02' else reason)
    assert x['profileClosed'] is False and x['hostOpen']==('H' in layer)
    assert x['bReported']==y['relatedPassingTests']
assert len(ids)==225 and len({k[:3] for k in ids})==m['families']==52
assert Counter(x['layer'] for x in A.values())==m['layers']=={'D':116,'J':47,'H':52,'J+H':5,'D+H':5}
left={k for k in ids if A[k]['aRelated']}
right={k for k in ids if B[k]['relatedPassingTests']}
host={k for k in ids if A[k]['hostOpen']}
assert right-left=={'N03.01','N03.06','N08.02'}
summary=dict(aRelated=len(left),bRelated=len(right),both=len(left&right),either=len(left|right),
    fullProfilesClosed=0,hostOpen=len(host),offlineOnly=len(ids-host),offlineWithLink=len((left|right)-host))
assert summary==m['summary']==a['summary'] and summary['offlineWithLink']==163
print('Reciprocal records, views and matrix matched',summary)
