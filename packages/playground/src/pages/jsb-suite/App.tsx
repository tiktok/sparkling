// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import { useEffect, useState } from '@lynx-js/react'
// sparkling-method lacks "type": "module" → CJS/ESM interop mismatch with
// verbatimModuleSyntax. The bundler resolves the default export correctly at runtime.
import _pipe from 'sparkling-method'
import { ThemeProvider } from '../../lib/theme.js'
import { DemoPage } from '../../components/DemoPage/index.js'
import {
  buildCases,
  fixtureBaseUrlFor,
  resultLine,
  runSuite,
  summaryLine,
  type CaseResult,
  type PipeLike,
} from '../../lib/jsbSuite.js'

import './App.css'

const pipe = _pipe as unknown as PipeLike

/**
 * E2E-only page (not listed on the home screen). It runs every case in
 * lib/jsbSuite.ts through the real JSB pipe and prints one line per case.
 * Maestro opens it via the home page's "Open Page" field and waits for the
 * `JSB_SUITE_RESULT:` line (see e2e/flows/playground/09-jsb-suite.yaml).
 */
function JsbSuiteContent() {
  const total = buildCases().length
  const [results, setResults] = useState<CaseResult[]>([])
  const [done, setDone] = useState(false)

  useEffect(() => {
    // @ts-ignore - lynx.__globalProps is injected by the Sparkling host
    const gp = (typeof lynx !== 'undefined' && lynx.__globalProps) || {}
    const env = { fixtureBaseUrl: fixtureBaseUrlFor((gp as Record<string, unknown>).os) }
    let cancelled = false
    runSuite({ pipe, env }, (result) => {
      if (!cancelled) setResults((prev) => [...prev, result])
    }).then(() => {
      if (!cancelled) setDone(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <DemoPage title="JSB Suite">
      <view className="jsb-suite">
        <text className="jsb-suite__summary">{summaryLine(results, total, done)}</text>
        {/* FAIL lines first so they stay visible in a truncated view hierarchy. */}
        {[...results.filter((r) => r.status === 'FAIL'), ...results.filter((r) => r.status !== 'FAIL')].map((r) => (
          <text key={r.id} className={`jsb-suite__line jsb-suite__line--${r.status.toLowerCase()}`}>
            {resultLine(r)}
          </text>
        ))}
      </view>
    </DemoPage>
  )
}

export function App() {
  return (
    <ThemeProvider>
      <JsbSuiteContent />
    </ThemeProvider>
  )
}
