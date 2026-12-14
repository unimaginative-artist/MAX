import {id,uint} from './contract.js';

// Closed offline schema. No live provider or hardware discovery.
const strings='coordinatorId workerId authenticatedCoordinator authenticatedWorker coordinatorRole workerRole policyDigest offerId offerWorkerId clockSource leadershipOwner'.split(' ');
const numbers='protocolVersion schemaVersion keyFromMs keyUntilMs rotationOverlapMs nowMs observedMs offerIssuedMs offerExpiresMs cpuWindowMs availableCpuBasisPoints availableRamBytes diskHeadroomBytes freeSlots gpuRequired clockObservedMs uncertaintyMs leadershipStartMs leadershipExpiresMs'.split(' ');
const isolation='isolated readOnly externalState fixedRunner networkDenied noCredentials modelToolsAbsent providerCounters treeControl'.split(' ');
const flags=['verifiedPins','revoked','offerConsumed','reliable',...isolation];

export function classify(x,p) {
    if(!x || Object.keys(x).length!==strings.length+numbers.length+flags.length+1 ||
        !strings.every(k=>Object.hasOwn(x,k)&&id(x[k])) ||
        !numbers.every(k=>Object.hasOwn(x,k)&&uint(x[k])) ||
        !flags.every(k=>Object.hasOwn(x,k)&&typeof x[k]==='boolean') ||
        !Object.hasOwn(x,'features') || !Array.isArray(x.features) || !x.features.every(id))
        return 'SCHEMA';
    const now=x.nowMs;
    if(x.coordinatorId!==p.coordinatorId || x.workerId!==p.workerId ||
        x.authenticatedCoordinator!==p.coordinatorId || x.authenticatedWorker!==p.workerId ||
        x.coordinatorRole!=='coordinator' || x.workerRole!=='worker' || !x.verifiedPins || x.revoked ||
        now<x.keyFromMs || now>=x.keyUntilMs || x.rotationOverlapMs>p.maxKeyOverlapMs) return 'IDENTITY';
    if(x.protocolVersion!==2 || x.schemaVersion!==1 || x.policyDigest!==p.policyDigest ||
        x.features.length!==p.requiredFeatures.length || !p.requiredFeatures.every(k=>x.features.includes(k))) return 'CAPABILITY';
    if(x.offerWorkerId!==x.workerId || x.offerConsumed || now<x.offerIssuedMs || now>=x.offerExpiresMs ||
        x.offerExpiresMs-x.offerIssuedMs>p.maxOfferMs || x.observedMs>now ||
        now-x.observedMs>p.maxObservationAgeMs || x.cpuWindowMs!==p.cpuWindowMs) return 'OFFER';
    if(x.availableCpuBasisPoints<p.minAvailableCpuBasisPoints || x.availableCpuBasisPoints>10000 ||
        x.availableRamBytes<p.minAvailableRamBytes || x.diskHeadroomBytes<p.minDiskHeadroomBytes ||
        x.freeSlots<p.slots || x.gpuRequired!==p.gpuCount) return 'CAPACITY';
    if(!x.reliable || x.clockSource!=='simulated-pinned' || x.clockObservedMs>now ||
        now-x.clockObservedMs>p.maxClockAgeMs || x.uncertaintyMs>p.maxUncertaintyMs) return 'CLOCK';
    if(x.leadershipOwner!==p.coordinatorId || x.leadershipStartMs>now || x.leadershipExpiresMs<=now ||
        x.leadershipExpiresMs-x.leadershipStartMs!==p.leadershipMs) return 'LEADERSHIP';
    if(!isolation.every(k=>x[k])) return 'ISOLATION';
    return 'ELIGIBLE_SIMULATION';
}