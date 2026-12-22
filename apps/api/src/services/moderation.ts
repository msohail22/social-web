export type Verdict = { action: "allow" } | { action: "flag" | "reject"; reason: string };

/**
 * Rule-based check run before content is saved. It fails closed: if it throws, the write fails.
 * Replace the rules here without touching the routes.
 */
export const moderate = (content: string, blockedTerms = ""): Verdict => {
	const text = content.toLowerCase();
	const terms = blockedTerms.split(",").map((term) => term.trim().toLowerCase()).filter(Boolean);

	if (terms.some((term) => text.includes(term))) {
		return { action: "reject", reason: "This content is not allowed." };
	}
	if ((text.match(/https?:\/\//g)?.length ?? 0) > 3) {
		return { action: "flag", reason: "Automatic check: many links" };
	}
	return { action: "allow" };
};
