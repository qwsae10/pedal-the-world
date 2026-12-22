// Architect-owned. Tunable constants in one place.

// Google Maps JavaScript API key. Visible to anyone by design, so it must stay
// restricted in the Google Cloud console to this site's address and to the
// Maps JavaScript API only.
export const GOOGLE_MAPS_API_KEY = 'AIzaSyD3JWQsswaowpr2P8JGZr5krttRD_rG04U';

// Mapillary client token (mapillary.com/dashboard/developers). A client token is
// public by design, like the Google key.
export const MAPILLARY_TOKEN = 'MLY|28314499558224011|3b5a270ac41acdb5321af0d4c60c0516';

// World Tour (src/core/tourGame.js). Distances here are metres she really
// pedals, not metres of road, so the travel multiplier never makes a leg easier.
// These are the defaults for the difficulty settings.
export const RIDE_LENGTHS_MIN = [10, 20, 30, 0];   // offered on the home screen; 0 = no limit
export const DEFAULT_RIDE_LENGTH_MIN = 20;
export const LEG_LENGTH_M = 320;             // pedalled distance to each question: about 0.2 miles
export const CHOICES_START = 6;              // choices when a leg begins
export const CHOICES_END = 3;                // choices left at the milestone
export const OPTION_DIFFICULTY = 'normal';   // how alike the wrong choices are: 'easy' | 'normal' | 'hard'
export const POINTS_BASE = 100;              // a right answer with CHOICES_END choices on the board
export const POINTS_PER_EXTRA_CHOICE = 50;   // more for each choice above CHOICES_END still there
export const STREAK_MULTIPLIERS = [[5, 2], [3, 1.5]];   // [right answers in a row, multiplier], highest first
export const DISTANCE_POINT_M = 10;          // one point for every this many metres pedalled
export const SOUND_VOLUME = 0.5;             // sound effects, 0..1

// Music played during rides. Files live in assets/music/. Each entry:
// { file, title, artist, credit } where credit is the line the licence asks
// for (shown in Settings), or '' for public-domain (CC0) tracks.
// Sources and licences are in assets/music/CREDITS.md. With an empty list the
// Music setting is hidden.
export const MUSIC_TRACKS = [
  { file: 'chill-lofi-inspired.ogg', title: 'Chill lofi inspired', artist: 'omfgdude, loop by qubodup', credit: '' },
  { file: 'carefree.mp3', title: 'Carefree', artist: 'Kevin MacLeod', credit: '"Carefree" Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0. https://creativecommons.org/licenses/by/4.0/' },
  { file: 'bossa-antigua.mp3', title: 'Bossa Antigua', artist: 'Kevin MacLeod', credit: '"Bossa Antigua" Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0. https://creativecommons.org/licenses/by/4.0/' },
  { file: 'funky-house.mp3', title: 'Funky House', artist: 'Of Far Different Nature', credit: '' },
  { file: 'easy-lemon.mp3', title: 'Easy Lemon', artist: 'Kevin MacLeod', credit: '"Easy Lemon" Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0. https://creativecommons.org/licenses/by/4.0/' },
];
export const FLY_ON_COUNTDOWN_S = 6;         // after an answer, fly to a new country after this long
export const FLY_ON_PEDAL_M = 40;            // pedalling fills the countdown too: this far would fill it by itself
export const ARRIVE_LOAD_MS = 900;           // a new country is shown once its picture has had this long to sharpen
export const VIEW_MAX_WAIT_MS = 6000;         // a view that has not finished loading after this long is shown as it is

// Ride engine
export const MAX_PLAUSIBLE_SPEED_MPS = 20;   // readings above this are clamped
export const MAX_TICK_GAP_MS = 3000;         // longer gaps count as a pause
export const FORWARD_CONE_DEG = 100;         // links within +/- this of travel heading are "forward"
export const TURN_OPTION_MIN_SEPARATION_DEG = 25;

// Dropper
export const DROP_SEARCH_RADIUS_M = 50000;
export const DROP_MAX_ATTEMPTS = 12;
// Most legs start somewhere worth looking at (src/data/places.js), not on a random highway.
export const DROP_SIGHT_CHANCE = 0.3;        // near a landmark or a famous town
export const DROP_TOWN_CHANCE = 0.55;        // in some other town; what is left starts anywhere at all
export const DROP_SIGHT_RADIUS_M = 300;
export const DROP_TOWN_SPREAD_M = 1200;      // how far from the middle of a town a leg can start
export const DROP_TOWN_RADIUS_M = 1500;

// Simulator
export const SIM_DEFAULT_SPEED_MPS = 5.5;    // about 20 km/h
export const SIM_MAX_SPEED_MPS = 12;

// Presentation
export const APP_NAME = 'Pedal the World';
export const UNITS = 'mi';                   // 'km' or 'mi'
export const LOOK_RECENTER_MS = 4000;        // after dragging the view, drift back to the road

// Travel multiplier: how much faster she moves through the world than she pedals.
export const TRAVEL_MULTIPLIERS = [1, 2, 3, 5];
export const DEFAULT_TRAVEL_MULTIPLIER = 3;

// Motion between panoramas (the glide planner, src/core/glide.js).
// The picture is magnified steadily as she rides: an object MOTION_REF_DEPTH_M
// ahead grows as it would in real life. The next panorama fades in just before
// she reaches it and carries on growing, so the motion never stops.
export const MOTION_REF_DEPTH_M = 30;        // smaller = stronger sense of speed; 0 turns the motion off
export const MOTION_MAX_SCALE = 1.8;         // stop magnifying one panorama beyond this (next one is late)
export const MOTION_ZOOM_CONE_DEG = 35;      // only magnify while looking roughly along the road
export const CROSSFADE_MS = 280;             // longest blend from one panorama to the next
export const CROSSFADE_MIN_MS = 110;         // shortest blend, used at high speed
export const CROSSFADE_STEP_FRACTION = 0.3;  // blend lasts this share of the time between panoramas
export const PANO_MIN_LOAD_MS = 320;         // a panorama that answered OK is shown no sooner than this after it started loading
export const PANO_MAX_WAIT_MS = 2500;        // show it anyway after this long
export const PREDICT_MAX_MS = 400;           // keep moving this long past the last speed reading, then hold
export const ENGINE_TICK_MS = 100;           // how often the ride engine is advanced between speed readings

// Ride styles: how the picture gets from one panorama to the next. She picks
// one on the home screen or while paused. Glide is the glide planner above;
// the rest are the jump planner (src/core/jumpPlanner.js).
export const RIDE_STYLES = [
  { id: 'leap', name: 'Leap', text: 'Hold one view and drift into it, then whoosh ahead when the bar fills.' },
  { id: 'lapse', name: 'Time-lapse', text: 'Charge the bar, then flick through the road you covered.' },
  { id: 'glide', name: 'Glide', text: 'Every view, growing steadily and fading into the next.' },
  { id: 'hop', name: 'Hop', text: 'Every view, with a little kick.' },
  { id: 'cut', name: 'Cut', text: 'Every view, plain.' },
];
export const DEFAULT_RIDE_STYLE = 'leap';
export const LEAP_LENGTH_M = 60;             // Leap: metres of travel between views
export const LAPSE_LENGTH_M = 150;           // Time-lapse: metres of travel per charge
export const LAPSE_FRAMES = 6;               // Time-lapse: views in one burst (each needs its own hidden viewer)
export const BURST_STEP_MS = 130;            // Time-lapse: one view every this long
export const BURST_GROW = 1.1;               // Time-lapse: each view grows this much while it shows
export const VIEW_DRIFT = 0.25;              // a held view grows this much by the time the bar is full
export const VIEW_LEAD_MS = 1000;            // start loading a view this long before it is needed, so it is sharp
