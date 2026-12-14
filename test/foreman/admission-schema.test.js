import test from 'node:test';
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import { read, profile } from './data.js';
import { hash } from '../../core/foreman/contract.js';
import { classify } from '../../core/foreman/profile.js';

const original = read('foreman/schemas.v1.json');
const schema = read('foreman/schemas.v1.1.json');
const patch = read('foreman/admission-schema-proposal.json');
const { base, cases } = read('foreman/admission.cases.json');
const ajv = new Ajv();
const validate = ajv.compile(schema.definitions.admission);
const union = ajv.compile(schema);

test('B applies exactly the twelve agreed replacements to the frozen packet', () => {
    assert.equal(hash(patch), '200047f690e5ff9c277beffc7d30f0daab739128100abd7f20e64da2aae31536');
    assert.equal(hash(schema), 'e1b5b11bf43e855de8bef7f1f9b5e47c743dd879e146ea6f31948a0371d0ffda');
    assert.equal(hash(profile), 'c2d3e3e498d39514b54104f430df87cb193e0ccdaa76ad373ff40a16ee281300');
    const expected = structuredClone(original);
    const props = expected.definitions.admission.properties;
    assert.equal(new Set(patch.map(op => op.path)).size, 12);
    assert.equal(patch.length, 12);
    for (const {op, path, value} of patch) {
        assert.equal(op, 'replace');
        const field = path.split('/').at(-1);
        assert.equal(path, '/definitions/admission/properties/' + field);
        assert.ok(Object.hasOwn(props, field));
        props[field] = value;
    }
    assert.deepEqual(schema, expected);
});

function compare(input, reason) {
    const valid = validate(input);
    assert.equal(union(input), valid);
    assert.equal(valid, reason !== 'SCHEMA');
    assert.equal(classify(input, profile), reason);
    return valid ? classify(input, profile) : 'SCHEMA';
}

test('schema-first validation reproduces all 113 reason codes and outcomes', () => {
    assert.equal(cases.length, 113);
    for (const c of cases) {
        const input = {...base, ...c.set};
        for (const key of c.omit) delete input[key];
        const reason = compare(input, c.reason);
        assert.equal(reason === 'ELIGIBLE_SIMULATION' ? 'pass' : 'block', c.expected, c.id);
    }
});

test('feature order is immaterial, membership and duplicates are CAPABILITY', () => {
    const features = [...base.features].reverse();
    compare({...base, features}, 'ELIGIBLE_SIMULATION');
    for (const values of [[], ['localOnly'], [...features, features[0]],
        [features[0], ...features.slice(0, -1)], [...features.slice(1), 'other']]) {
        compare({...base, features: values}, 'CAPABILITY');
    }
});

test('all eleven identifier fields and feature items reject malformed identifiers', () => {
    const keys = Object.keys(base).filter(key => typeof base[key] === 'string');
    assert.equal(keys.length, 11);
    for (const bad of ['', 'has space', 'bad/path', 'x'.repeat(129), null, 42]) {
        for (const key of keys) compare({...base, [key]: bad}, 'SCHEMA');
        compare({...base, features: [bad]}, 'SCHEMA');
    }
    compare({...base, offerId:'x'.repeat(128)}, 'ELIGIBLE_SIMULATION');
});