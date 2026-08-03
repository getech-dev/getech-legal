export type ProductModule = 'admin' | 'legal'

export function moduleEnabled(module: ProductModule): boolean {
  const key = module === 'admin' ? 'MODULE_ADMIN' : 'MODULE_LEGAL'
  return process.env[key] === 'true'
}

