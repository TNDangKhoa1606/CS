import os from 'node:os';
import { CLIENT_PORT, WS_PORT } from '../shared/types.js';

export function getLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];

  for (const ifaceList of Object.values(interfaces)) {
    if (!ifaceList) continue;
    for (const iface of ifaceList) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }

  return addresses;
}

export function getLanClientUrls(): string[] {
  const ips = getLanIpv4Addresses();
  if (ips.length === 0) {
    return [`http://localhost:${CLIENT_PORT}`];
  }
  return ips.map((ip) => `http://${ip}:${CLIENT_PORT}`);
}

export function printStartupBanner(): string[] {
  const lanUrls = getLanClientUrls();
  console.log('');
  console.log('==============================================================');
  console.log('   KHÁM RĂNG CÁ SẤU KINH DỊ  —  AUTHORITATIVE LAN SERVER');
  console.log('==============================================================');
  console.log(`   WebSocket Server : ws://0.0.0.0:${WS_PORT}`);
  console.log(`   Local Client URL : http://localhost:${CLIENT_PORT}`);
  for (const url of lanUrls) {
    console.log(`   LAN Join URL     : ${url}`);
  }
  console.log('==============================================================');
  console.log('');
  return lanUrls;
}
