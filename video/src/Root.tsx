import { Composition } from "remotion";

import { Demo, totalFrames } from "./Demo";
import { FPS } from "./scenes";

export function Root() {
  return <Composition id="Demo" component={Demo} durationInFrames={totalFrames()} fps={FPS} width={1920} height={1080} />;
}
