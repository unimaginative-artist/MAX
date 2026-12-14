// Typed boundary for comparing offline bytes. It has no dispatch or admission API.
import Ajv from 'ajv';
import {createPublicKey,verify} from 'node:crypto';
import {canonical,hash,parseWire,requireThat as check,sha,timestamp} from '../../../core/foreman/contract.js';
import {schema,domains,limits} from './schema.js';

const ajv=new Ajv({inlineRefs:false,ownProperties:true});
ajv.addSchema(schema,'wire');
export const wire=value=>Buffer.from(canonical(value));
export const tagged=(label,value)=>Buffer.concat([Buffer.from(label+'\n'),wire(value)]);
export const digest=(label,value)=>sha(tagged(label,value));
export function verifyExample(type,envelope,pin){
    check(Object.hasOwn(domains,type) && pin?.type===type && pin.keyId===envelope.keyId &&
        pin.keyId.startsWith('test-only.') && /^[0-9a-f]{64}$/.test(pin.publicKeyHex),'PIN');
    const key=createPublicKey({key:Buffer.from('302a300506032b6570032100'+pin.publicKeyHex,'hex'),type:'spki',format:'der'});
    const {signature,...unsigned}=envelope;
    check(verify(null,tagged(domains[type],unsigned),key,Buffer.from(signature,'base64url')),'SIGNATURE');
}
function inspect(x){
    if(typeof x==='string')check(x.isWellFormed(),'UNICODE');
    if(!x || typeof x!=='object')return;
    if(Object.hasOwn(x,'payload') && Object.hasOwn(x,'signature'))check(wire(x).length<=limits.envelope,'SIZE');
    if(x.binding && x.events)check(wire(x).length<=limits.History,'SIZE');
    if(x.encoding==='base64'){
        check(x.data.length===4*Math.ceil(x.byteCount/3),'ARTIFACT');
        const bytes=Buffer.from(x.data,'base64');
        check(bytes.length===x.byteCount && bytes.toString('base64')===x.data &&
            Buffer.from(bytes.toString()).equals(bytes) && sha(bytes)===x.sha256,'ARTIFACT');
    }
    for(const [name,v] of Object.entries(x)){
        if(['issuedAt','authorityExpiresAt','workerExpiresAt','startedAt','finishedAt','treeStoppedAt',
            'effectiveExpiry','verifiedAt','decidedAt','deadline'].includes(name))timestamp(v);
        inspect(v);
    }
}
export function decode(type,bytes){
    check(Object.hasOwn(schema.definitions,type),'TYPE');
    const cap=type.endsWith('Envelope')?limits.envelope:limits[type]??limits.Detail;
    check(Buffer.isBuffer(bytes)&&bytes.length<=cap,'SIZE');
    const x=parseWire(bytes);
    const valid=ajv.getSchema('wire#/definitions/'+type);
    check(valid(x),'SHAPE');
    inspect(x);
    if(type==='Profile')check(x.reserveMs>=x.worstMs+x.marginMs,'RESERVE');
    if(type==='Detail'||type==='FailureDetail'){
        const order=['issue','claim','launch','seal'].flatMap(stage=>['machine_b','max-prime'].map(host=>stage+'/'+host));
        check(x.measurements.length===x.timing.measurementHashes.length,'MEASUREMENTS');
        let last=-1;
        for(const [i,m] of x.measurements.entries()){
            const pos=order.indexOf(m.payload.stage+'/'+m.payload.hostId);
            check(pos>last && hash(m)===x.timing.measurementHashes[i],'MEASUREMENTS');
            last=pos;
        }
        if(type==='FailureDetail'){
            const seal=x.failureSeal.payload;
            check((x.witness?hash(x.witness):null)===seal.witnessHash &&
                (x.noLaunch?hash(x.noLaunch):null)===seal.noLaunchHash,'SEAL');
        }
    }
    return x;
}
export function headerBytes(raw){
    check(Buffer.isBuffer(raw) && raw.length<=limits.rawAuthority,'SIZE');
    return raw.toString('base64url');
}
export function authority(headers){
    const entries=headers.filter(([name])=>name.toLowerCase()==='x-foreman-authority');
    check(entries.length===1,'HEADERS');
    const value=entries[0][1];
    check(typeof value==='string' && value.length<=limits.authorityHeader && /^[A-Za-z0-9_-]+$/.test(value),'ENCODING');
    const bytes=Buffer.from(value,'base64url');
    check(headerBytes(bytes)===value,'ENCODING');
    return decode('GrantEnvelope',bytes);
}

// Offline framing only. Preserve duplicate raw headers until checked and
// distinguish a sender-side preflight size failure from receiver encoding.
export function framing({headers=[],bytes,type,side}){
    const unique=new Set();
    for(const [name,value] of headers){
        const k=name.toLowerCase();
        if(k==='content-encoding' && value!=='identity')return 'SIZE';
        if(k.startsWith('x-foreman-') || k==='idempotency-key' || k==='x-max-node-id'){
            if(unique.has(k))return 'ENCODING';
            unique.add(k);
        }
    }
    if(type==='authority'){
        if(side==='send'){
            if(bytes.length>limits.rawAuthority)return 'SIZE';
            type='GrantEnvelope';
        }else{
            try{authority(headers);return 'OK';}catch{return 'ENCODING';}
        }
    }
    try{ decode(type,bytes);return 'OK'; }
    catch(err){return err.code==='SIZE'?'SIZE':'ENCODING';}
}
