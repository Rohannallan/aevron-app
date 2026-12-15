/** Strip internal state even when generation was interrupted inside the tag. */
export function stripInternalState(text: string): string {
  return text.replace(/<state_delta>[\s\S]*?<\/state_delta>/gi, '')
    .replace(/<state_delta>[\s\S]*$/i, '')
    .replace(/<\/?(?:s(?:t(?:a(?:t(?:e(?:_(?:d(?:e(?:l(?:t(?:a)?)?)?)?)?)?)?)?)?)?)?$/i, '')
    .trim()
}

/**
 * Remove engine plumbing from a reply the thinker can see.
 * Does not trim: stream chunks are sanitized on the accumulated string and
 * often rely on surrounding whitespace. Ordinary research prose that says
 * "unconfirmed" is kept; only the verification templates are removed.
 */
export function sanitizeVisibleExplorerReply(text: string): string {
  return text
    .replace(/Note:\s*I wasn['’]t able to confirm[^\n]*/gi, '')
    .replace(/I wasn['’]t able to confirm\s*[“"']?\(floor-mandated claim\)[”"']?[^\n]*/gi, '')
    .replace(/\btreat that as unconfirmed\.?/gi, '')
    .replace(/I could verify these points;\s*I left out the parts I could not confirm\.?/gi, '')
    .replace(/\(floor-mandated claim\)/gi, '')
    .replace(/\bfloor-mandated\b/gi, '')
    .replace(/\bverification gate\b/gi, '')
    .replace(/\bTier\s*[12]\b/g, '')
    .replace(/\bHaiku\b/g, '')
    .replace(/\bThe thinker['’]s\b/g, 'Your')
    .replace(/\bthe thinker['’]s\b/g, 'your')
    .replace(/\bThe thinker is\b/g, 'You are')
    .replace(/\bthe thinker is\b/g, 'you are')
    .replace(/\bThe thinker\b/g, 'You')
    .replace(/\bthe thinker\b/g, 'you')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
}

export const VERIFICATION_UNAVAILABLE_MESSAGE =
  'I could not establish reliable support for the factual claims needed here. I have withheld that answer rather than presenting those claims as established.'
