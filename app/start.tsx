'use client'

import { useEffect } from 'react'

export function Start() {
  useEffect(() => void import('./playground.js'), [])
  return null
}
