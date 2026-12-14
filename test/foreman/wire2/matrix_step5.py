"""Index exact passing test titles. No host or full-profile acceptance inferred."""
import collections,hashlib,json,re,sys
from pathlib import Path

docs=Path(__file__).resolve().parents[3]/'docs'
raw=(docs/'FOREMAN_MACHINE_B_PHASE_6_MATRIX_P2.md').read_bytes()
digest=hashlib.sha256(raw).hexdigest()
assert digest=='f25c42f9c061dcde522bae527047c259e2269e49a05be12f356df0202f5a17cc'
log=Path(sys.argv[1]).read_text(encoding='utf-8-sig')
assert 'ℹ fail 0' in log and 'ℹ skipped 0' in log
titles=[re.sub(r' \([0-9.]+ms\)$','',line.strip()[2:]) for line in log.splitlines() if line.strip().startswith('✔ ')]
aliases={}
for family,names in {
    '03':'manifest term offer policy feature_order goal digest',
    '08':'overlong_term epoch replacement_lease discontinuity renewal',
    '29':'gap repeated reverse - drift impossible_transition -',
    '46':'signed inside orphan - -',
    '47':'cannot_infer_marker_absence_from_a_lost_journal new_clock_cannot_attest_denial'
}.items():
    for i,name in enumerate(names.split(),1):
        if name!='-':
            aliases[f'N{family}.{i:02}']=('N'+family+' '+('competing seal forbidden after ' if family=='46' else '')+name.replace('_',' '))
aliases.update({'N02.01':'N02 wire','N02.04':'stale registration','N02.05':'missing verify',
 'N06.02':'N06 revoked','N06.04':'N06 expiry equality','N30.01':'N30 domain','N31.01':'N31 count',
 'N32.02':'N32 no receipt','N34.01':'N34 truncated event journal','N35.01':'N35 altered core',
 'N52.03':'N52 contradictory signed measurements policy','N52.04':'N52 contradictory signed measurements interrupted'})
rows=[]
for line in raw.decode().splitlines():
    if not re.match(r'^\| N\d\d\.\d\d ',line):continue
    ident,side,case,code,profile=[s.strip() for s in line.strip('|').split('|')]
    owner,layer=side.split(' / ')
    evidence=sorted(set(t for t in titles if ident in t or (ident in aliases and aliases[ident] in t)))
    gaps=[]
    if 'H' in layer:gaps.append('host validation prohibited')
    if layer!='H':
        gaps.append('full profile and independent review outstanding' if evidence else 'no exact local test linked')
    if ident.startswith(('N40.','N49.04')):gaps.append('Q before insertion where applicable, retain P or A after insertion')
    rows.append(dict(id=ident,owner=owner,layer=layer,variation=case,expected=code,profile=profile,
        relatedPassingTests=evidence,open=gaps))
counts=collections.Counter(r['layer'] for r in rows)
assert len(rows)==len({r['id'] for r in rows})==225 and len({r['id'][:3] for r in rows})==52
assert counts=={'D':116,'J':47,'H':52,'J+H':5,'D+H':5}
assert sum('H' in r['layer'] for r in rows)==62
linked=sum(bool(r['relatedPassingTests']) for r in rows)
data=dict(matrixHash=digest,layers=counts,hostOpen=62,linked=linked,rows=rows)
(docs/'FOREMAN_MACHINE_B_WIRE_2_STEP_5_MATRIX.json').write_bytes(json.dumps(data,ensure_ascii=False,sort_keys=True,indent=2).encode())
print(counts,linked,'related test links by variation, not profile passes')
