// Focused executable checks for the pure trust-boundary and minimisation logic.
// Run with: npx tsx scripts/check-login-observation.mjs
import assert from 'node:assert/strict'
import { clientIp, describeDevice, observationFrom } from '../apps/web/lib/auth/observation-data.ts'

const request = (headers = {}) => new Request('https://legal.getech.dev/api/auth/login', { headers })

assert.equal(clientIp(request({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7' })), '198.51.100.7', 'uses the proxy-appended rightmost hop')
assert.equal(clientIp(request({ 'x-forwarded-for': 'attacker, 2001:db8::7' })), '2001:db8::7', 'ignores spoofed leading values')
assert.equal(clientIp(request({ 'x-forwarded-for': 'not-an-ip', 'x-real-ip': '192.0.2.4' })), '192.0.2.4', 'falls back only after validating XFF')
assert.equal(clientIp(request({ 'x-forwarded-for': '::ffff:192.0.2.8' })), '192.0.2.8', 'normalises IPv4-mapped IPv6')
assert.equal(clientIp(request()), null, 'does not invent an address')

assert.deepEqual(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605.1 Version/18.0 Mobile/15E148 Safari/604.1'), {
  browser: 'Safari', operatingSystem: 'iOS/iPadOS', deviceClass: 'mobile',
})
assert.deepEqual(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0 Safari/537.36'), {
  browser: 'Chrome', operatingSystem: 'Windows', deviceClass: 'desktop',
})

const untrustedGeo = observationFrom(request({
  'x-forwarded-for': '198.51.100.8',
  'cf-ipcountry': 'NG',
  'x-vercel-ip-city': 'Lagos',
}))
assert.equal(untrustedGeo?.countryCode, null, 'ignores caller-supplied geo headers by default')
assert.equal(untrustedGeo?.city, null, 'ignores caller-supplied city by default')

console.log('login observation checks passed')
