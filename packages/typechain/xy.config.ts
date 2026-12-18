import type { XyConfig } from '@ariestools/toolchain'

const config: XyConfig = {
  compile: {
    entryMode: 'all',
    neutral: true,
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
