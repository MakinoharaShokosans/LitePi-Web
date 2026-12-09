/**
 * Turning a `JSON.parse` failure into something a human can act on.
 *
 * `SyntaxError` reports a byte offset, which is useless in a hand-edited config file.
 * Everything the bridge parses reports through here so the message is the same shape:
 * what went wrong, and where.
 */

/** A JSON syntax error as `message (line L, column C)`. */
export function describeJsonError(text: string, error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	const offset = /position (\d+)/.exec(message)?.[1];
	if (offset === undefined) return message;
	const upto = text.slice(0, Number(offset));
	const line = upto.split("\n").length;
	const column = upto.length - upto.lastIndexOf("\n");
	return `${message.split("\n")[0]} (line ${line}, column ${column})`;
}
