import fs from 'node:fs';
export const read=name=>JSON.parse(fs.readFileSync(new URL('../../docs/'+name,import.meta.url)));
export const vector=read('FOREMAN_INTEROP_VECTORS.json');
export const body=read('foreman/request.vector.json');
export const profile=read('foreman/admission.v1.json');
export const origin=Date.parse(vector.timing.origin);
export const pin=role=>{
    const v=role==='grant'?vector.authority:vector.soma;
    return {role,keyId:v.envelope.keyId,publicKeyHex:v.publicKeyHex,from:origin-1,until:origin+60000,revoked:false,testOnly:true};
};