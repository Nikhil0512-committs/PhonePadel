import { expect, it } from 'vitest';
import { graphicsOptions, quality, renderRatio } from '../src/screen/finish';

it('renders QHD on common desktop displays regardless of display scaling',()=>{
  for (const [w,h,dpr] of [[2560,1440,1],[1920,1080,1],[1280,720,2],[3840,2160,1]] as const) {
    const ratio=renderRatio('2K',w,h,dpr);
    expect([Math.floor(w*ratio),Math.floor(h*ratio)]).toEqual([2560,1440]);
  }
});

it('respects saved modes and limits GPU work on wide and small screens',()=>{
  for(const mode of graphicsOptions) expect(quality(mode)).toBe(mode);
  expect(quality('unknown')).toBe('Auto');
  expect(renderRatio('2K',390,844,3)).toBe(2);
  expect(renderRatio('2K',5120,1440,1)**2*5120*1440).toBeCloseTo(2560*1440);
  expect(renderRatio('Performance',2560,1440,1)).toBeLessThan(.66);
  expect(renderRatio('Low',1280,720,1)).toBe(1);
});
