/**
 * The contract's numbers, as the console reads them.
 *
 * `types.ts` beside this file is the one import for shapes; this is the one import for the
 * sizes both halves enforce. A feature never reaches past `api/` into `shared/`, and a module
 * here never writes down its own copy of a cap the bridge already refuses.
 */

export { MAX_IMAGES, MAX_INLINED_FILES, MAX_TURNS, TURNS_PER_PAGE } from "../../../shared/constants.ts";
