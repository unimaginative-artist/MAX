import {manifest} from './schema.js';
import {wire} from './codec.js';
import {examples} from './examples.js';
import {controls} from './controls.js';
import {sha} from '../../../core/foreman/contract.js';
export function artifacts(){
    const packet=examples();
    const files={'manifest.json':wire(manifest),'examples.json':wire(packet),'malformed.json':wire(controls(packet))};
    const index={documentType:'offline-only-never-submit',jointVerification:'pending',executionAllowed:false,
        dispatchAllowed:false,extensionHash:null,manifestCandidate:sha(files['manifest.json']),
        files:Object.entries(files).map(([path,b])=>({path,bytes:b.length,sha256:sha(b)}))};
    return {...files,'checkpoint.json':wire(index)};
}
