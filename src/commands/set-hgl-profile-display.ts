import { useSetAtom } from "jotai";
import { useCallback } from "react";
import { HGL_PANEL_ID } from "src/panels/hgl-profile/create-panel";
import {
  DEFAULT_PROFILE_DISPLAY_OPTIONS,
  type ProfileDisplayOptions,
} from "src/panels/hgl-profile/display-options";
import {
  contentStateFor,
  withContentState,
} from "src/panels/panel-content-state";
import { panelContentStateAtom } from "src/state/panels";

export function useSetHglProfileDisplay() {
  const setContentStates = useSetAtom(panelContentStateAtom);

  return useCallback(
    (change: Partial<ProfileDisplayOptions>) => {
      setContentStates((states) =>
        withContentState(states, HGL_PANEL_ID, "hgl-profile", {
          ...DEFAULT_PROFILE_DISPLAY_OPTIONS,
          ...contentStateFor(states, HGL_PANEL_ID, "hgl-profile"),
          ...change,
        }),
      );
    },
    [setContentStates],
  );
}
