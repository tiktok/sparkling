// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.

/**
 * JSB end-to-end test suite.
 *
 * Every case goes through the real bridge: `pipe.call(name)` ->
 * `NativeModules.spkPipe.call` -> native MethodPipe lookup by name ->
 * param model parsing/validation -> handler -> callback back into JS.
 * Nothing is mocked. The jsb-suite page runs these cases and renders one line
 * per case so Maestro (and humans reading the CI artifacts) can see the exact
 * response code of every call.
 *
 * Status codes are shared by both platforms (see IDLBridgeMethod.kt and
 * MethodStatus.swift): 1 = success, -2 = method not registered,
 * -3 = invalid parameter.
 */

export const CODE_SUCCESS = 1
export const CODE_UNREGISTERED = -2
export const CODE_INVALID_PARAM = -3

export const PROBE_EVENT_NAME = 'e2e.probeEvent'

export interface PipeResponse {
  code?: number
  msg?: string
  data?: any
}

export interface PipeLike {
  call: (method: string, params: unknown, callback: (v: unknown) => void) => void
  on: (eventName: string, callback: (...args: any[]) => void) => unknown
  off: (eventName: string, callback: (...args: any[]) => void) => void
}

export interface SuiteEnv {
  /** Base URL of scripts/e2e/fixture-server.py as reachable from the device. */
  fixtureBaseUrl: string
}

export interface CaseContext {
  pipe: PipeLike
  env: SuiteEnv
  /** Values produced by earlier cases (e.g. a saved file path). */
  shared: Record<string, unknown>
}

export interface CaseOutcome {
  response: PipeResponse
  /** Extra detail to show next to the code, e.g. what an event carried. */
  note?: string
}

export interface JsbCase {
  id: string
  /**
   * Gating cases decide the suite result. Non-gating ("info") cases document
   * behaviour that is not specified yet (e.g. type coercion); their result is
   * shown but does not fail the suite.
   */
  gating: boolean
  run: (ctx: CaseContext) => Promise<CaseOutcome>
  /** Returns null when the outcome is as expected, otherwise the reason. */
  expect: (outcome: CaseOutcome, ctx: CaseContext) => string | null
}

export type CaseStatus = 'PASS' | 'FAIL' | 'INFO'

export interface CaseResult {
  id: string
  status: CaseStatus
  code: number | undefined
  detail: string
}

export const DEFAULT_CASE_TIMEOUT_MS = 20000

export function callPipe(
  pipe: PipeLike,
  method: string,
  params: unknown,
  timeoutMs = DEFAULT_CASE_TIMEOUT_MS,
): Promise<PipeResponse> {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve({ code: undefined, msg: `timeout after ${timeoutMs}ms` })
    }, timeoutMs)
    try {
      pipe.call(method, params, (raw: unknown) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(normalizeResponse(raw))
      })
    } catch (error) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: undefined, msg: `pipe.call threw: ${String(error)}` })
    }
  })
}

export function normalizeResponse(raw: unknown): PipeResponse {
  if (typeof raw === 'string') {
    try {
      return normalizeResponse(JSON.parse(raw))
    } catch {
      return { code: undefined, msg: `unparseable response: ${raw.slice(0, 80)}` }
    }
  }
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, any>
    return { code: typeof r.code === 'number' ? r.code : undefined, msg: r.msg, data: r.data }
  }
  return { code: undefined, msg: `unexpected response: ${String(raw)}` }
}

/** Order-insensitive deep equality for JSON-like values (42 and 42.0 are equal). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') return a === b
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((v, i) => jsonEqual(v, b[i]))
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object).sort()
    const kb = Object.keys(b as object).sort()
    if (!jsonEqual(ka, kb)) return false
    return ka.every((k) => jsonEqual((a as any)[k], (b as any)[k]))
  }
  return false
}

export function expectCode(expected: number) {
  return (outcome: CaseOutcome): string | null =>
    outcome.response.code === expected
      ? null
      : `expected code ${expected}, got ${String(outcome.response.code)} (${outcome.response.msg ?? ''})`
}

function expectAll(...checks: Array<(o: CaseOutcome, ctx: CaseContext) => string | null>) {
  return (outcome: CaseOutcome, ctx: CaseContext): string | null => {
    for (const check of checks) {
      const reason = check(outcome, ctx)
      if (reason) return reason
    }
    return null
  }
}

/** Waits for one event carrying `token`, or resolves null after `timeoutMs`. */
export function waitForProbeEvent(
  pipe: PipeLike,
  token: string,
  timeoutMs: number,
): { promise: Promise<unknown>; cancel: () => void } {
  let listener: ((...args: any[]) => void) | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = () => {
    if (listener) {
      try {
        pipe.off(PROBE_EVENT_NAME, listener)
      } catch {
        // ignore: emitter already gone
      }
      listener = null
    }
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }
  const promise = new Promise<unknown>((resolve) => {
    listener = (...args: any[]) => {
      const payload = args[0]
      if (extractEventToken(payload) === token) {
        cancel()
        resolve(payload)
      }
    }
    pipe.on(PROBE_EVENT_NAME, listener)
    timer = setTimeout(() => {
      cancel()
      resolve(null)
    }, timeoutMs)
  })
  return { promise, cancel }
}

/**
 * Both platforms wrap event params as `{ code, containerID, data: <params> }`
 * (LynxBridgeProtocol.sendEvent / LynxPipeEngine.fireEvent). Accept the bare
 * params too so a future unwrapped format still reports what it received.
 */
export function extractEventToken(payload: unknown): string | undefined {
  if (typeof payload === 'string') {
    try {
      return extractEventToken(JSON.parse(payload))
    } catch {
      return undefined
    }
  }
  if (!payload || typeof payload !== 'object') return undefined
  const p = payload as Record<string, any>
  const data = typeof p.data === 'string' ? safeParse(p.data) : p.data
  if (data && typeof data === 'object' && typeof data.token === 'string') return data.token
  if (typeof p.token === 'string') return p.token
  return undefined
}

function safeParse(value: string): any {
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

const ECHO_PAYLOAD = {
  s: 'sparkling',
  n: 42,
  f: 1.5,
  b: true,
  arr: [1, 'two', false],
  obj: { nested: 'value', list: ['a', 'b'] },
}

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='

const STORAGE_KEY = 'e2e.jsbSuite.key'
const STORAGE_VALUE = 'sparkling-e2e-value'

export function buildCases(): JsbCase[] {
  return [
    // --- Lookup ----------------------------------------------------------
    {
      id: 'lookup/unregistered-method',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'e2e.doesNotExist', {}) }),
      expect: expectCode(CODE_UNREGISTERED),
    },

    // --- Param / result round trip through the debug-only probe method ----
    {
      id: 'e2e.echo/round-trip',
      gating: true,
      run: async ({ pipe }) => {
        const response = await callPipe(pipe, 'e2e.echo', { payload: ECHO_PAYLOAD })
        return { response, note: `payloadJson=${String(response.data?.payloadJson).slice(0, 120)}` }
      },
      expect: expectAll(expectCode(CODE_SUCCESS), ({ response }) => {
        const echoed = safeParse(String(response.data?.payloadJson ?? ''))
        return jsonEqual(echoed, ECHO_PAYLOAD) ? null : 'echoed payload differs from what was sent'
      }),
    },
    {
      id: 'e2e.echo/no-payload',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'e2e.echo', {}) }),
      expect: expectCode(CODE_SUCCESS),
    },

    // --- Native -> JS events (pipe.on) -----------------------------------
    {
      id: 'event/pipe.on-receives-native-event',
      gating: true,
      run: async ({ pipe }) => {
        const token = `tok-${Date.now()}`
        const waiter = waitForProbeEvent(pipe, token, 10000)
        const response = await callPipe(pipe, 'e2e.emitEvent', { token })
        const payload = response.code === CODE_SUCCESS ? await waiter.promise : (waiter.cancel(), null)
        return {
          response: { ...response, data: { received: payload != null } },
          note: payload == null ? 'no event received' : `event token=${extractEventToken(payload)}`,
        }
      },
      expect: expectAll(expectCode(CODE_SUCCESS), ({ response }) =>
        response.data?.received ? null : `no ${PROBE_EVENT_NAME} event with the sent token within 10s`,
      ),
    },
    {
      id: 'e2e.emitEvent/missing-token',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'e2e.emitEvent', {}) }),
      expect: expectCode(CODE_INVALID_PARAM),
    },

    // --- storage -----------------------------------------------------------
    {
      id: 'storage.setItem/ok',
      gating: true,
      run: async ({ pipe }) => ({
        response: await callPipe(pipe, 'storage.setItem', { key: STORAGE_KEY, data: STORAGE_VALUE }),
      }),
      expect: expectCode(CODE_SUCCESS),
    },
    {
      id: 'storage.getItem/ok',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'storage.getItem', { key: STORAGE_KEY }) }),
      expect: expectAll(expectCode(CODE_SUCCESS), ({ response }) =>
        response.data?.data === STORAGE_VALUE ? null : `expected data "${STORAGE_VALUE}", got ${JSON.stringify(response.data?.data)}`,
      ),
    },
    {
      id: 'storage.removeItem/ok',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'storage.removeItem', { key: STORAGE_KEY }) }),
      expect: expectCode(CODE_SUCCESS),
    },
    {
      id: 'storage.getItem/after-remove',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'storage.getItem', { key: STORAGE_KEY }) }),
      expect: expectAll(expectCode(CODE_SUCCESS), ({ response }) => {
        const value = response.data?.data
        return value == null || value === '' ? null : `expected no value after removeItem, got ${JSON.stringify(value)}`
      }),
    },
    {
      id: 'storage.setItem/missing-key',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'storage.setItem', { data: 'x' }) }),
      expect: expectCode(CODE_INVALID_PARAM),
    },
    {
      id: 'storage.getItem/missing-key',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'storage.getItem', {}) }),
      expect: expectCode(CODE_INVALID_PARAM),
    },
    {
      id: 'storage.removeItem/missing-key',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'storage.removeItem', {}) }),
      expect: expectCode(CODE_INVALID_PARAM),
    },
    {
      id: 'storage.setItem/key-wrong-type',
      gating: false,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'storage.setItem', { key: 123, data: 'x' }) }),
      expect: expectCode(CODE_INVALID_PARAM),
    },
    {
      id: 'storage.getItem/key-null',
      gating: false,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'storage.getItem', { key: null }) }),
      expect: expectCode(CODE_INVALID_PARAM),
    },

    // --- media -------------------------------------------------------------
    {
      id: 'media.saveDataURL/ok',
      gating: true,
      run: async ({ pipe, shared }) => {
        const response = await callPipe(pipe, 'media.saveDataURL', {
          dataURL: SAMPLE_PNG_DATA_URL,
          filename: 'e2e-suite',
          extension: 'png',
        })
        const filePath = response.data?.filePath
        if (typeof filePath === 'string' && filePath) shared.savedFilePath = filePath
        return { response, note: `filePath=${String(filePath)}` }
      },
      expect: expectAll(expectCode(CODE_SUCCESS), ({ response }) =>
        typeof response.data?.filePath === 'string' && response.data.filePath ? null : 'missing filePath',
      ),
    },
    {
      id: 'media.saveDataURL/missing-dataURL',
      gating: true,
      run: async ({ pipe }) => ({
        response: await callPipe(pipe, 'media.saveDataURL', { filename: 'e2e-suite', extension: 'png' }),
      }),
      expect: expectCode(CODE_INVALID_PARAM),
    },
    {
      id: 'media.downloadFile/ok',
      gating: true,
      run: async ({ pipe, env }) => {
        const response = await callPipe(pipe, 'media.downloadFile', {
          url: `${env.fixtureBaseUrl}/sample.png`,
          extension: 'png',
        })
        return { response, note: `httpCode=${String(response.data?.httpCode)}` }
      },
      expect: expectAll(expectCode(CODE_SUCCESS), ({ response }) =>
        Number(response.data?.httpCode) === 200 ? null : `expected httpCode 200, got ${String(response.data?.httpCode)}`,
      ),
    },
    {
      id: 'media.downloadFile/missing-url',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'media.downloadFile', { extension: 'png' }) }),
      expect: expectCode(CODE_INVALID_PARAM),
    },
    {
      id: 'media.uploadFile/ok',
      gating: true,
      run: async ({ pipe, env, shared }) => {
        const response = await callPipe(pipe, 'media.uploadFile', {
          url: `${env.fixtureBaseUrl}/upload`,
          filePath: shared.savedFilePath,
        })
        return { response, note: `response=${stringifyShort(response.data?.response)}` }
      },
      expect: expectAll(expectCode(CODE_SUCCESS), (_o, { shared }) =>
        shared.savedFilePath ? null : 'no file from media.saveDataURL/ok to upload',
      ),
    },
    {
      id: 'media.uploadFile/missing-url',
      gating: true,
      run: async ({ pipe, shared }) => ({
        response: await callPipe(pipe, 'media.uploadFile', { filePath: shared.savedFilePath ?? '/tmp/none.png' }),
      }),
      expect: expectCode(CODE_INVALID_PARAM),
    },
    {
      id: 'media.uploadImage/ok',
      gating: true,
      run: async ({ pipe, env, shared }) => {
        const response = await callPipe(pipe, 'media.uploadImage', {
          url: `${env.fixtureBaseUrl}/upload`,
          filePath: shared.savedFilePath,
        })
        return { response, note: `response=${stringifyShort(response.data?.response)}` }
      },
      expect: expectCode(CODE_SUCCESS),
    },
    {
      id: 'media.uploadImage/missing-url',
      gating: true,
      run: async ({ pipe, shared }) => ({
        response: await callPipe(pipe, 'media.uploadImage', { filePath: shared.savedFilePath ?? '/tmp/none.png' }),
      }),
      expect: expectCode(CODE_INVALID_PARAM),
    },

    // --- router (opening pages is covered by the UI flows) ----------------
    {
      id: 'router.open/missing-scheme',
      gating: true,
      run: async ({ pipe }) => ({ response: await callPipe(pipe, 'router.open', {}) }),
      expect: expectCode(CODE_INVALID_PARAM),
    },
  ]
}

function stringifyShort(value: unknown): string {
  let text: string
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value)
  } catch {
    text = String(value)
  }
  return String(text).slice(0, 80)
}

export async function runCase(testCase: JsbCase, ctx: CaseContext): Promise<CaseResult> {
  let outcome: CaseOutcome
  try {
    outcome = await testCase.run(ctx)
  } catch (error) {
    outcome = { response: { code: undefined, msg: `case threw: ${String(error)}` } }
  }
  let reason: string | null
  try {
    reason = testCase.expect(outcome, ctx)
  } catch (error) {
    reason = `expectation threw: ${String(error)}`
  }
  const status: CaseStatus = reason == null ? 'PASS' : testCase.gating ? 'FAIL' : 'INFO'
  const parts = [reason ?? '', outcome.note ?? ''].filter(Boolean)
  return { id: testCase.id, status, code: outcome.response.code, detail: parts.join(' | ') }
}

export async function runSuite(
  ctx: Omit<CaseContext, 'shared'>,
  onResult?: (result: CaseResult, index: number) => void,
  cases: JsbCase[] = buildCases(),
): Promise<CaseResult[]> {
  const full: CaseContext = { ...ctx, shared: {} }
  const results: CaseResult[] = []
  for (let i = 0; i < cases.length; i += 1) {
    const result = await runCase(cases[i], full)
    results.push(result)
    onResult?.(result, i)
  }
  return results
}

/** The single line Maestro waits for, e.g. `JSB_SUITE_RESULT: PASS 22/22`. */
export function summaryLine(results: CaseResult[], total: number, done: boolean): string {
  if (!done) return `JSB_SUITE_RESULT: RUNNING ${results.length}/${total}`
  const failed = results.filter((r) => r.status === 'FAIL').length
  const gating = results.filter((r) => r.status !== 'INFO').length
  const passed = gating - failed
  return failed === 0 ? `JSB_SUITE_RESULT: PASS ${passed}/${gating}` : `JSB_SUITE_RESULT: FAIL ${failed} of ${gating}`
}

export function resultLine(result: CaseResult): string {
  const code = result.code === undefined ? 'none' : String(result.code)
  return `[${result.status}] ${result.id} code=${code}${result.detail ? ` | ${result.detail}` : ''}`
}

/** Host-side fixture server URL as seen from the Android emulator / iOS simulator. */
export function fixtureBaseUrlFor(os: unknown, port = 18923): string {
  const host = String(os ?? '').toLowerCase() === 'android' ? '10.0.2.2' : '127.0.0.1'
  return `http://${host}:${port}`
}
