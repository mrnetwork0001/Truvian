import React from "react";
import { Composition, Still } from "remotion";
import { Film } from "./Film";
import { Poster } from "./Poster";
import { SteadyFlier } from "./Flier";
import { T } from "./timing";

export const Root: React.FC = () => (
  <>
    <Composition id="Truvian" component={Film} durationInFrames={T.totalFrames} fps={T.fps} width={1920} height={1080} />
    <Still id="Poster" component={Poster} width={1920} height={1080} />
    <Still id="SteadyFlier" component={SteadyFlier} width={1920} height={1080} />
  </>
);
