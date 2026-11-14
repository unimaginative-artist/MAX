import { jest, describe, test, expect, beforeEach } from '@jest/globals';
import { SemanticIndex } from '../../../core/SemanticIndex.js';

describe('SemanticIndex — L1 LRU Query Cache', () => {
    let indexer;
    let mockMax;
    let queryCalls;

    beforeEach(() => {
        queryCalls = 0;
        mockMax = {
            kb: {
                _ready: true,
                query: async () => {
                    queryCalls++;
                    return [
                        { source_path: process.cwd() + '/core/Brain.js', content: 'export class Brain {}' }
                    ];
                },
                ingest: async () => ({ message: 'Ingested' })
            }
        };
        indexer = new SemanticIndex(mockMax);
        indexer._ready = true;
    });

    test('initializes with search cache and default TTL', () => {
        expect(indexer._searchCache).toBeInstanceOf(Map);
        expect(indexer._cacheTTLMs).toBe(60000);
    });

    test('serves repeated queries from L1 cache without calling KB', async () => {
        const res1 = await indexer.search('Brain', 2);
        expect(res1).toContain('Codebase Context');
        expect(queryCalls).toBe(1);

        const res2 = await indexer.search('Brain', 2);
        expect(res2).toBe(res1);
        expect(queryCalls).toBe(1); // Cached! No additional query call
    });

    test('invalidates cache when indexFile is triggered', async () => {
        await indexer.search('Brain', 2);
        expect(queryCalls).toBe(1);

        // Modify/index a file
        await indexer.indexFile(process.cwd() + '/core/Brain.js');
        expect(indexer._searchCache.size).toBe(0);

        // Next search must re-query KB
        await indexer.search('Brain', 2);
        expect(queryCalls).toBe(2);
    });
});
