// Shared types. Architect-owned: builders must not edit this file.
// Units: metres, metres/second, degrees clockwise from north, milliseconds.

/**
 * @typedef {Object} LatLng
 * @property {number} lat
 * @property {number} lng
 */

/**
 * One Street View panorama and the panoramas reachable from it.
 * @typedef {Object} Pano
 * @property {string} id
 * @property {number} lat
 * @property {number} lng
 * @property {PanoLink[]} links
 */

/**
 * @typedef {Object} PanoLink
 * @property {string} id       id of the neighbouring panorama
 * @property {number} heading  direction to travel to reach it
 */

/**
 * Source of panoramas. The Google implementation lives in src/maps/googlePano.js;
 * tests use an in-memory fake.
 * @typedef {Object} PanoProvider
 * @property {(id: string) => Promise<Pano|null>} getPano   null: there is no such panorama
 * @property {(point: LatLng, radiusM: number) => Promise<Pano|null>} findNear
 *   Nearest official outdoor panorama within radiusM, or null if there is none.
 *   Both reject when the question could not be asked, such as with no internet.
 */

/**
 * Where pedalling speed comes from: the bike's sensor or the test pedals (src/ui/speed.js).
 * @typedef {Object} SpeedSource
 * @property {() => void} start
 * @property {() => void} stop
 * @property {(listener: (speedMps: number) => void) => (() => void)} onSpeed
 *   Subscribe to speed readings. Returns an unsubscribe function. A source
 *   should emit at least once a second while started, including zeros.
 */

/**
 * A choice offered when more than one way forward exists.
 * @typedef {Object} TurnOption
 * @property {string} id        pano id the option leads to
 * @property {number} heading   absolute heading of the option
 * @property {number} relative  heading relative to travel direction, -180..180
 *                              (negative = left)
 */

/**
 * Snapshot emitted by the ride engine whenever something changes.
 * @typedef {Object} RideState
 * @property {Pano} pano              panorama currently shown
 * @property {number} heading         current direction of travel
 * @property {number} speedMps        latest speed reading
 * @property {number} distanceM       real distance pedalled this ride (speed x time)
 * @property {number} travelM         distance moved through the world: pedalled
 *                                    distance with the travel multiplier applied
 * @property {number} multiplier      current travel multiplier (1 = realistic)
 * @property {string|null} nextPanoId   panorama the engine will move to next (the
 *                                      rider's chosen turn, else the default), or
 *                                      null when there is nowhere to go
 * @property {number|null} nextHeading  heading of the link to nextPanoId
 * @property {number|null} stepLengthM  metres from pano to nextPanoId; null until
 *                                      the next panorama has been fetched
 * @property {number} stepProgress    0..1, how far along the current step
 * @property {number} pendingM        metres travelled past `pano` and not yet spent
 *                                    on a move (known even while stepLengthM is null)
 * @property {number} elapsedMs       time since the ride started, paused time excluded
 * @property {TurnOption[]} turnOptions  ways forward at the upcoming step; empty
 *                                       or length 1 when there is no real choice
 * @property {string|null} chosenTurnId  option the rider tapped, if any
 * @property {boolean} moved          true when this snapshot is a move to a new pano
 * @property {boolean} offline        the last request for a panorama failed; it is being tried again
 * @property {number} sinceNewM       metres travelled since the ride last reached a panorama it had not seen
 */

/**
 * @typedef {Object} RideEngine
 * @property {(start: Pano, initialHeading?: number) => void} begin
 * @property {(speedMps: number, nowMs: number) => Promise<void>} tick
 *   Feed a speed reading with its timestamp. Integrates distance and advances
 *   through panoramas when enough distance has accumulated.
 * @property {(panoId: string) => void} chooseTurn
 * @property {(toTravelM: number) => Promise<{id: string, heading: number}|null>} lookAhead
 *   The panorama the ride will be at once travelM gets there, if she takes no other turn.
 * @property {(listener: (state: RideState) => void) => (() => void)} onState
 * @property {() => RideState|null} getState
 * @property {() => void} pause
 * @property {() => void} resume
 * @property {(multiplier: number) => void} setMultiplier
 *   Scales movement through the world from now on. distanceM, speedMps and
 *   elapsedMs stay real; travelM and panorama movement are multiplied.
 */

/**
 * Glide planner (src/core/glide.js): decides, frame by frame, what the two
 * stacked panorama layers show so that forward motion never stops. Pure logic:
 * the Street View view feeds it ride states, load results and the clock, and
 * applies the GlideFrame it returns. Slots are the two layers, numbered 0 and 1.
 *
 * @typedef {Object} Glide
 * @property {(state: RideState, nowMs: number, opts?: {snap?: boolean}) => void} onState
 *   Feed every ride state. snap = this is a new place: show it without a fade.
 * @property {(slot: number, panoId: string, nowMs: number) => void} setStatusOk
 *   The view reports that the panorama it loaded into a slot answered OK.
 *   Ignored unless panoId is what the planner last asked that slot to load.
 * @property {(paused: boolean, nowMs: number) => void} setPaused
 *   Paused = forward motion freezes. A fade already running still finishes.
 * @property {(nowMs: number, input?: GlideInput) => GlideFrame} frame
 *   Call once per animation frame. Advances motion and fades to nowMs.
 */

/**
 * @typedef {Object} GlideInput
 * @property {number} [lookOffsetDeg]   how far the rider's view is turned away
 *                                      from the travel direction, -180..180 (default 0)
 * @property {boolean} [reducedMotion]  true = no zoom motion and no fades
 */

/**
 * @typedef {Object} GlideFrame
 * @property {GlideLoad[]} loads     panoramas to start loading now (usually empty).
 *                                   Each is reported once, on the frame it is decided.
 * @property {number} front          slot of the main layer: fully opaque, receives touches
 * @property {number} top            slot drawn above the other: the layer fading in
 *                                   during a fade, otherwise the same as front
 * @property {GlideLayer[]} layers   one per slot, indexed by slot
 * @property {number|null} heading   direction of travel the camera should face, or
 *                                   null before the first state
 * @property {boolean} swapped       front changed on this frame
 * @property {boolean} snap          front changed on this frame because of a snap:
 *                                   the view should face `heading` at once, level
 * @property {boolean} fading        a crossfade is in progress
 */

/**
 * @typedef {Object} GlideLoad
 * @property {number} slot
 * @property {string} panoId
 * @property {number} heading   direction the camera will face when this is shown
 */

/**
 * @typedef {Object} GlideLayer
 * @property {string|null} panoId  panorama the slot holds (or is loading)
 * @property {number} opacity      0..1; the front layer is always 1
 * @property {number} scale        magnification relative to the base view, >= 1.
 *                                 Grows as the rider moves; this is the motion.
 */

/**
 * The stacked panorama layers the jump planner (src/core/jumpPlanner.js) works
 * through: one slot in front, the others hidden behind it where views load out
 * of sight. Slots are numbered from 0. The real one is src/ui/panoStage.js.
 *
 * @typedef {Object} PanoStage
 * @property {number} front   slot on screen
 * @property {number} back    the spare slot the every-panorama styles load into
 * @property {number} count
 * @property {boolean} busy   a whoosh is playing: do not load into or swap slots
 * @property {(n: number) => void} ensure   adds hidden slots until there are n
 * @property {(slot: number) => string|null} idOf   panorama a slot holds or is loading
 * @property {(slot: number, panoId: string, heading: number, nowMs: number) => void} load
 * @property {(slot: number, nowMs: number) => boolean} ready   its picture has arrived
 * @property {(slot: number, nowMs: number) => boolean} [sharp]   its picture has arrived well enough to open a new country on
 * @property {(scale: number) => void} setScale   magnifies the front picture, >= 1
 * @property {() => void} swap     instant cut to the back slot
 * @property {() => void} kick     a small settle after a cut
 * @property {() => void} whoosh   the front picture rushes away, revealing the back slot
 * @property {(slot: number) => void} show   instant cut to any slot
 * @property {(slot: number, from: number, to: number, durationMs: number, easing?: string) => void} surge
 *   the picture in a slot grows or shrinks between two scales
 * @property {() => void} settle   finishes a whoosh at once
 */

/**
 * @typedef {Object} JumpPlanner
 * @property {(state: RideState, nowMs: number, opts?: {snap?: boolean}) => void} onState
 *   Feed every ride state. snap = a new place: show it at once.
 * @property {(nowMs: number, travelM: number) => ({frac: number}|null)} frame
 *   Call once per animation frame with the distance travelled so far (smoothed
 *   between ride states). Returns progress to the next view, 0..1, or null for
 *   the styles that show every panorama.
 * @property {(style: string, nowMs: number, lengthM?: number) => void} setStyle
 *   Switches style from where the rider is. lengthM overrides the distance between views.
 */

/**
 * @typedef {Object} Country
 * @property {string} code       ISO 3166-1 alpha-2, upper case
 * @property {string} name       English short name
 * @property {string} continent  e.g. "Europe"
 */

/**
 * @typedef {Object} Drop
 * @property {Pano} pano
 * @property {Country} country
 * @property {string} place   its name in src/data/places.js, e.g. "Oaxaca"
 */

/**
 * A clue about the country (src/core/clues.js).
 * @typedef {Object} Clue
 * @property {string} icon
 * @property {string} text
 */

/**
 * World Tour snapshot (src/core/tourGame.js).
 * @typedef {Object} TourState
 * @property {'travelling'|'riding'|'question'|'reveal'|'staying'|'finished'} phase
 *   travelling: a new place is needed (call startLeg). riding: on the way to the
 *   question. question: choices on screen. reveal: answer shown. staying: riding
 *   on after the answer, no question. finished: the ride is over.
 * @property {number} legIndex          0-based count of legs started; -1 before the first
 * @property {number} legLengthM        metres pedalled from the start of a leg to its question
 * @property {number} legProgressM      metres pedalled this leg
 * @property {Country[]} choices        choices still on the board, in a fixed order
 * @property {string[]} struck          codes she has tried and that were wrong; one miss is allowed
 * @property {Clue[]} clues             clues earned so far on this leg, in the order she got them
 * @property {'luck'|'welcome'|'finale'|null} golden  why this stop counts double; null if it does not
 * @property {string|null} journey      id of the journey she chose for this leg
 * @property {string} place             name of the place, set with answer; empty before
 * @property {number} pointsNow         what a right answer would score now, streak included
 * @property {Country|null} answer      the country, set only in 'reveal' and 'staying'
 * @property {Country|null} guess       her pick, set with answer
 * @property {boolean|null} correct
 * @property {number} lastPoints        points the last answer earned
 * @property {number} score             answerPoints + distancePoints + bonusPoints
 * @property {number} answerPoints
 * @property {number} bonusPoints       extra points, e.g. sprints won
 * @property {number} distancePoints
 * @property {number} streak            right answers in a row
 * @property {number} bestStreak
 * @property {number} multiplier        streak multiplier the next right answer would get
 * @property {number} pedalledM         metres really pedalled this ride
 * @property {number} elapsedMs         time spent pedalling (src/core/rideMeter.js)
 * @property {number|null} rideLengthMs null = no limit
 * @property {number|null} remainingMs  time left on the clock; null = no limit
 * @property {boolean} timeUp           the clock has run out; the leg in hand is the last, unless she adds one
 * @property {boolean} finaleDone       the golden last stop has begun or been
 * @property {LegResult[]} results
 */

/**
 * @typedef {Object} LegResult
 * @property {Country} answer
 * @property {Country} guess    her last pick
 * @property {boolean} correct  true on the second try too
 * @property {number} tries     1 or 2
 * @property {string} place
 * @property {LatLng} at        where the leg began
 * @property {number} points
 * @property {number} choices   how many choices were on the board when she answered
 * @property {number} legM      metres pedalled before she answered
 */

/**
 * @typedef {Object} TourGame
 * @property {() => TourState} getState
 * @property {(listener: (state: TourState) => void) => (() => void)} onState
 * @property {() => Promise<Drop|null>} startLeg
 *   Finds the next place (phase 'travelling' only). null if the ride ended meanwhile.
 * @property {() => Promise<Pano|null>} prepareLeg
 *   During a question or its answer: finds the next place early. null if there is none.
 * @property {(totals: {pedalledM: number, elapsedMs: number}) => void} update
 *   The ride's running totals. Removes choices, asks the question at the
 *   milestone and ends a stay when the clock runs out.
 * @property {() => boolean} guessNow     answer before the milestone
 * @property {(code: string) => boolean} submitGuess
 * @property {() => boolean} stay         after the answer: keep riding this road
 * @property {(o?: {ticket?: {journey: string, among: string[], region: string[]}, encore?: boolean}) => boolean} flyOn
 *   after the answer or a stay: a new country, or the end if time is up. ticket: on a journey she chose.
 *   encore: one more country though time is up
 * @property {() => boolean} giveClue     the country's third clue, earned by pedalling; false if there is none to give
 * @property {(points: number) => boolean} addBonus   extra points from outside the questions
 * @property {() => boolean} finish       end the ride now
 */

/**
 * Minimal key-value store, so core never touches localStorage directly.
 * @typedef {Object} KeyValueStore
 * @property {(key: string) => string|null} getItem
 * @property {(key: string, value: string) => void} setItem
 */

export {};
