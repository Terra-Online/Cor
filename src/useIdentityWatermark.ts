import { useLayoutEffect } from 'react';
import type { AdminUser } from './api';

function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function watermarkTile(nickname: string, uid: string) {
  const approximateWidth = Array.from(nickname).reduce((width, char) => width + (char.charCodeAt(0) > 127 ? 16 : 9), 0);
  const fitted = approximateWidth > 174 ? ' textLength="174" lengthAdjust="spacingAndGlyphs"' : '';
  const tile = (x: number, y: number) => `
    <g transform="translate(${x} ${y}) rotate(-25)">
      <text y="-3" font-size="16"${fitted}>${escapeText(nickname)}</text>
      <text y="15" font-size="12">OEM ID · ${escapeText(uid)}</text>
    </g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="416" height="248" viewBox="0 0 416 248">
    <g font-family="system-ui,sans-serif" font-weight="600" fill="#747b88" text-anchor="middle">
      ${tile(104, 62)}${tile(312, 186)}
    </g>
  </svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function useIdentityWatermark(user?: AdminUser) {
  const nickname = user?.nickname?.trim();
  const uid = user?.uid?.trim();
  useLayoutEffect(() => {
    if (!uid) return;
    document.body.style.setProperty('--page-watermark', watermarkTile(nickname || 'Nickname unavailable', uid));
    return () => {
      document.body.style.removeProperty('--page-watermark');
    };
  }, [nickname, uid]);
}
