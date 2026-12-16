// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import { describe, expect, it } from 'vitest'
import {
  CODE_INVALID_PARAM,
  CODE_SUCCESS,
  CODE_UNREGISTERED,
  PROBE_EVENT_NAME,
  buildCases,
  callPipe,
  extractEventToken,
  fixtureBaseUrlFor,
  jsonEqual,
  normalizeResponse,
  resultLine,
  runSuite,
  summaryLine,
  type PipeLike,
} from '../jsbSuite.js'

/**
 * In-memory pipe that behaves like a correct native implementation. It lets the
 * unit test prove that a well-behaved bridge passes every gating case, so a
 * FAIL on device means the real bridge differs from the contract.
 */
function createFakePipe(): PipeLike {
  const store = new Map<string, unknown>()
  const listeners = new Map<string, Set<(...args: any[]) => void>>()
  const required: Record<string, string[]> = {
    'storage.setItem': ['key', 'data'],
    'storage.getItem': ['key'],
    'storage.removeItem': ['key'],
    'media.saveDataURL': ['dataURL', 'filename', 'extension'],
    'media.downloadFile': ['url', 'extension'],
    'media.uploadFile': ['url', 'filePath'],
    'media.uploadImage': ['url'],
    'router.open': ['scheme'],
    'e2e.emitEvent': ['token'],
    'e2e.echo': [],
  }
  return {
    call(method, params, callback) {
      const p = (params ?? {}) as Record<string, any>
      setTimeout(() => {
        if (!(method in required)) return callback({ code: CODE_UNREGISTERED, msg: 'not registered' })
        const missing = required[method].filter((k) => p[k] == null || typeof p[k] !== 'string' && k === 'key')
        if (missing.length) return callback({ code: CODE_INVALID_PARAM, msg: `missing ${missing.join(',')}` })
        switch (method) {
          case 'storage.setItem':
            store.set(p.key, p.data)
            return callback({ code: CODE_SUCCESS, data: {} })
          case 'storage.getItem':
            return callback({ code: CODE_SUCCESS, data: { data: store.get(p.key) ?? null } })
          case 'storage.removeItem':
            store.delete(p.key)
            return callback({ code: CODE_SUCCESS, data: {} })
          case 'media.saveDataURL':
            return callback({ code: CODE_SUCCESS, data: { filePath: `/tmp/${p.filename}.${p.extension}` } })
          case 'media.downloadFile':
            return callback({ code: CODE_SUCCESS, data: { httpCode: 200, filePath: '/tmp/x.png' } })
          case 'media.uploadFile':
          case 'media.uploadImage':
            return callback({ code: CODE_SUCCESS, data: { response: '{"ok":true}' } })
          case 'e2e.echo':
            return callback({ code: CODE_SUCCESS, data: { payloadJson: p.payload ? JSON.stringify(p.payload) : undefined } })
          case 'e2e.emitEvent':
            callback({ code: CODE_SUCCESS, data: {} })
            listeners.get(PROBE_EVENT_NAME)?.forEach((l) => l({ code: 1, data: { token: p.token } }))
            return
          default:
            return callback({ code: CODE_SUCCESS, data: {} })
        }
      }, 0)
    },
    on(name, cb) {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name)!.add(cb)
      return cb
    },
    off(name, cb) {
      listeners.get(name)?.delete(cb)
    },
  }
}

describe('jsbSuite', () => {
  it('passes every gating case against a contract-conforming bridge', async () => {
    const results = await runSuite({ pipe: createFakePipe(), env: { fixtureBaseUrl: 'http://127.0.0.1:18923' } })
    const failures = results.filter((r) => r.status === 'FAIL').map(resultLine)
    expect(failures).toEqual([])
    expect(results).toHaveLength(buildCases().length)
    expect(summaryLine(results, results.length, true)).toMatch(/^JSB_SUITE_RESULT: PASS \d+\/\d+$/)
  })

  it('reports FAIL when the bridge returns the wrong code', async () => {
    const pipe = createFakePipe()
    const broken: PipeLike = {
      ...pipe,
      call: (method, params, cb) =>
        method === 'storage.getItem' ? cb({ code: CODE_SUCCESS, data: {} }) : pipe.call(method, params, cb),
    }
    const results = await runSuite({ pipe: broken, env: { fixtureBaseUrl: 'http://x' } })
    expect(results.find((r) => r.id === 'storage.getItem/missing-key')?.status).toBe('FAIL')
    expect(summaryLine(results, results.length, true)).toMatch(/^JSB_SUITE_RESULT: FAIL /)
  })

  it('fails the event case when no event arrives', async () => {
    const pipe = createFakePipe()
    const silent: PipeLike = { ...pipe, on: (_n, cb) => cb, off: () => {} }
    const eventCase = buildCases().filter((c) => c.id === 'event/pipe.on-receives-native-event')
    const results = await runSuite({ pipe: silent, env: { fixtureBaseUrl: 'http://x' } }, undefined, eventCase)
    expect(results[0].status).toBe('FAIL')
  }, 15000)

  it('treats a missing callback as a timeout instead of hanging', async () => {
    const hanging: PipeLike = { call: () => {}, on: (_n, cb) => cb, off: () => {} }
    const res = await callPipe(hanging, 'x', {}, 10)
    expect(res.code).toBeUndefined()
    expect(res.msg).toContain('timeout')
  })

  it('extracts event tokens from wrapped and bare payloads', () => {
    expect(extractEventToken({ code: 1, data: { token: 'a' } })).toBe('a')
    expect(extractEventToken({ data: '{"token":"b"}' })).toBe('b')
    expect(extractEventToken({ token: 'c' })).toBe('c')
    expect(extractEventToken('{"data":{"token":"d"}}')).toBe('d')
    expect(extractEventToken(null)).toBeUndefined()
  })

  it('compares JSON values independent of key order', () => {
    expect(jsonEqual({ a: 1, b: [1, { c: 'x' }] }, { b: [1, { c: 'x' }], a: 1.0 })).toBe(true)
    expect(jsonEqual({ a: 1 }, { a: 2 })).toBe(false)
    expect(jsonEqual([1, 2], [2, 1])).toBe(false)
  })

  it('normalizes string and object responses', () => {
    expect(normalizeResponse('{"code":1,"data":{"x":1}}')).toEqual({ code: 1, msg: undefined, data: { x: 1 } })
    expect(normalizeResponse({ code: -3, msg: 'bad' })).toEqual({ code: -3, msg: 'bad', data: undefined })
    expect(normalizeResponse(undefined).code).toBeUndefined()
  })

  it('picks the host address per platform', () => {
    expect(fixtureBaseUrlFor('android')).toBe('http://10.0.2.2:18923')
    expect(fixtureBaseUrlFor('ios')).toBe('http://127.0.0.1:18923')
  })
})
