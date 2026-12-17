/**
 * Turns questionnaire answers into reply text for the reply loop (step 7).
 *
 * Answers to a question tied to a decision become one "Label: answer" line, using a label the
 * reply matcher recognises for that decision. Answers to custom questions are added as plain lines.
 * The labels are BriefReady's, not the client's, so the import also returns `sourceTexts` (the
 * client's answers as they appear in the reply): matchReply only accepts quotes inside them.
 */
import { LABEL_HINTS } from './replyMatcher.js';

export const DECISION_REPLY_LABELS = Object.freeze({
  deliverable: 'Deliverable',
  platform: 'Platform',
  pageCount: 'Pages',
  featureList: 'Features',
  deadline: 'Deadline',
  budget: 'Budget',
  contentSupply: 'Content',
  designStyle: 'Design style',
  hostingDomain: 'Hosting and domain',
  usersRoles: 'Users and roles',
  definitionOfDone: 'Definition of done',
  revisions: 'Revisions',
});

/** The decision a reply label is read as by the matcher (null if none). */
export function labelHintKey(label) {
  const hit = LABEL_HINTS.find(([, re]) => re.test(String(label).trim()));
  return hit ? hit[0] : null;
}

/**
 * @param {{id:string, text:string, decisionKey?:string|null}[]} questions  in questionnaire order
 * @param {{id:string, answer:string}[]} answers
 * @returns {{ text: string, sourceTexts: string[], answeredCount: number }}
 */
export function buildQuestionnaireReply(questions, answers) {
  const byId = new Map((answers || []).map((a) => [a.id, typeof a.answer === 'string' ? a.answer : '']));
  const lines = [];
  const sourceTexts = [];
  for (const q of questions || []) {
    // One line per answer: newlines inside an answer become spaces so a label applies to all of it.
    const answer = (byId.get(q.id) || '').replace(/\s*\n\s*/g, ' ').trim();
    if (!answer) continue;
    const label = q.decisionKey ? DECISION_REPLY_LABELS[q.decisionKey] : null;
    lines.push(label ? `${label}: ${answer}` : answer);
    sourceTexts.push(answer);
  }
  return { text: lines.join('\n'), sourceTexts, answeredCount: sourceTexts.length };
}

export const IMPORT_HANDOFF_KEY = 'briefready.questionnaireImport.v1';
