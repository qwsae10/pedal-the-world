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
export const POINTS_BASE = 100;              // a right answer with CHOICES_END choices on the board
export const POINTS_PER_EXTRA_CHOICE = 50;   // more for each choice above CHOICES_END still there
export const STREAK_MULTIPLIERS = [[5, 2], [3, 1.5]];   // [right answers in a row, multiplier], highest first
export const GOLDEN_CHANCE = 0.18;           // a stop after the first is golden this often, never two running
export const GOLDEN_MULTIPLIER = 2;          // what a golden stop does to its points
export const TAILWIND_FILL = 0.9;            // legs' worth of pedalling, at her usual pace, to fill the tailwind
export const TAILWIND_POINTS = 50;           // what a tailwind gives when there is no clue left to give
export const TAILWIND_MS = 14000;            // how long it is felt: the music lifts and the road rushes
export const DISTANCE_POINT_M = 10;          // one point for every this many metres pedalled
export const SOUND_VOLUME = 0.5;             // sound effects, 0..1

// Music for rides: recordings in assets/music/ride/, made ready by tools/prepare_music.py.
// The makers let anyone use them; CC BY asks for the credit shown in Settings.
// key: semitones from C, so the sound effects can match. Estimated by measuring, not by ear.
// Earlier music is still in assets/music/, unused (see CREDITS.md there).
export const MUSIC_TRACKS = [
  { file: 'smooth-sailing', key: 5, title: 'Smooth Sailing', by: 'Jason Shaw', from: 'https://audionautix.com', licence: 'CC BY 4.0' },
  { file: 'tropical-contact', key: 0, title: 'Tropical Contact', by: 'Jason Shaw', from: 'https://audionautix.com', licence: 'CC BY 4.0' },
  { file: 'latin-house', key: -3, title: 'Latin House Bed', by: 'Jason Shaw', from: 'https://audionautix.com', licence: 'CC BY 4.0' },
  { file: 'spanish-summer', key: -3, title: 'Spanish Summer', by: 'Jason Shaw', from: 'https://audionautix.com', licence: 'CC BY 4.0' },
  { file: 'samba-isobel', key: 0, title: 'Samba Isobel', by: 'Kevin MacLeod', from: 'https://incompetech.com', licence: 'CC BY 4.0' },
  { file: 'disco-lounge', key: 5, title: 'Disco Lounge', by: 'Kevin MacLeod', from: 'https://incompetech.com', licence: 'CC BY 4.0' },
  { file: 'chill-wave', key: 0, title: 'Chill Wave', by: 'Kevin MacLeod', from: 'https://incompetech.com', licence: 'CC BY 4.0' },
  { file: 'cuban-sandwich', key: 0, title: 'Cuban Sandwich', by: 'Kevin MacLeod', from: 'https://incompetech.com', licence: 'CC BY 4.0' },
  { file: 'walking-away', key: -5, title: 'Walking Away', by: 'HoliznaCC0', from: 'https://freemusicarchive.org/music/holiznacc0', licence: 'CC0 1.0' },
  { file: 'summer-break', key: 0, title: 'Summer Break', by: 'HoliznaCC0', from: 'https://freemusicarchive.org/music/holiznacc0', licence: 'CC0 1.0' },
];
export const FLY_ON_COUNTDOWN_S = 20;        // after an answer, fly to a new country after this long
export const FLY_ON_PEDAL_M = 170;           // pedalling fills the countdown too: this far would fill it by itself
export const FLIGHT_MS = 1500;               // the plane crosses the screen for at least this long
export const CLUE_MS = 11000;                // how long a clue stays up while she rides
export const LOST_ROAD_M = 260;              // travelled this far without a new view: the road has run out
export const ARRIVE_LOAD_MS = 900;           // a new country is shown once its picture has had this long to sharpen
export const ARRIVE_TRIES = 10;             // a new country with no picture at all is asked for this often before landing anyway
export const VIEW_MAX_WAIT_MS = 6000;         // a view that has not finished loading after this long is shown as it is

// Ride engine
export const MAX_PLAUSIBLE_SPEED_MPS = 20;   // readings above this are clamped
export const MAX_TICK_GAP_MS = 3000;         // longer gaps count as a pause
export const FORWARD_CONE_DEG = 100;         // links within +/- this of travel heading are "forward"
export const TURN_OPTION_MIN_SEPARATION_DEG = 25;

// Dropper
export const DROP_RADIUS_M = 150;            // src/data/places.js names exact spots, so look close by
export const DROP_MAX_ATTEMPTS = 12;
export const DROP_SIGHT_CHANCE = 0.6;        // a famous spot; the rest start in an ordinary town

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
