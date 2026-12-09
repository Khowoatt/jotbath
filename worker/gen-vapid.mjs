// สร้างกุญแจ VAPID: รันด้วย  node gen-vapid.mjs
import { generateKeyPairSync } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pub = publicKey.export({ format: 'jwk' }), prv = privateKey.export({ format: 'jwk' });
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]).toString('base64url');
console.log('VAPID_PUBLIC_KEY  =', raw);
console.log('VAPID_PRIVATE_KEY =', prv.d);
console.log('\nเอา VAPID_PUBLIC_KEY ไปใส่ทั้งใน config.js และใน Worker\nเอา VAPID_PRIVATE_KEY ใส่ใน Worker เท่านั้น ห้ามใส่ใน config.js หรือ GitHub');
