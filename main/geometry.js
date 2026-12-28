// Window geometry for the top-docked panel. Pure functions so they can be unit-tested.
//
// Adapted from TO-DO Panel's platform.panelBounds (MIT, see NOTICE.md): the window always
// hangs from the top edge of the display's work area (below a top taskbar), centred
// horizontally. The kanban board needs far more room than TO-DO Panel's 1240 x 540, so the
// expanded size scales with the screen instead of being fixed.

const COLLAPSED_WIDTH = 240;
const COLLAPSED_HEIGHT = 38;
const EXPANDED_MIN = { width: 960, height: 540 };
const EXPANDED_MAX = { width: 1760, height: 1000 };
const SIDE_MARGIN = 48; // total horizontal breathing room, split left/right
const HEIGHT_RATIO = 0.86;

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

/**
 * @param {{x:number,y:number,width:number,height:number}} workArea display.workArea in DIP
 * @param {boolean} expanded
 */
function panelBounds(workArea, expanded) {
  let width;
  let height;
  if (expanded) {
    width = Math.min(workArea.width, clamp(workArea.width - SIDE_MARGIN, EXPANDED_MIN.width, EXPANDED_MAX.width));
    height = Math.min(
      workArea.height,
      clamp(Math.round(workArea.height * HEIGHT_RATIO), EXPANDED_MIN.height, EXPANDED_MAX.height),
    );
  } else {
    width = Math.min(COLLAPSED_WIDTH, workArea.width);
    height = Math.min(COLLAPSED_HEIGHT, workArea.height);
  }
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: workArea.y,
    width,
    height,
  };
}

module.exports = { panelBounds, COLLAPSED_WIDTH, COLLAPSED_HEIGHT };
