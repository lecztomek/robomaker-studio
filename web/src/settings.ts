// Project settings that the compiler needs (sensor calibration, safety).

export interface IrSettings {
  dark: number; // IR intensity when the sensor sees nothing
  light: number; // IR intensity when it sees something
}

export interface ProjectSettings {
  ir: IrSettings[]; // index = IR sensor (IR 1 = 0)
  untilTimeoutS: number; // hidden limit for "silnik ... aż" blocks
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  ir: [
    { dark: 50, light: 600 },
    { dark: 50, light: 600 },
  ],
  untilTimeoutS: 5,
};

// "widzi coś" threshold: halfway between dark and light.
export function irThreshold(s: IrSettings): number {
  return (s.dark + s.light) / 2;
}
