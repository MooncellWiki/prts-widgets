/** 流体背景的参数，帖文可以带，没带的用默认值 */
export interface FluidParams {
  scale?: number;
  yStretch?: number;
  octaves?: number;
  warp?: number;
  hue?: number;
  edgePos?: number;
  edgeWidth?: number;
  glowIntensity?: number;
  speed?: number;
  windSpeed?: number;
  colorOverrides?: {
    bgWhite?: string;
    shadowGray?: string;
    accentGlow?: string;
  };
}
