import type { XyConfig } from '@ariestools/toolchain'

const config: XyConfig = {
  compile: {
    entryMode: 'all',
    browser: true,
    node: true,
  },
  commands: {
    publint: {
      rules: {
        'pub.platform': 'warn',
        'pub.compileTargets': 'warn',
      },
    },
  },
}

export default config
