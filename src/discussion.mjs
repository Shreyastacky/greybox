import { loadPrompt } from './prompts.mjs';
import { auditAnswer, QualityError } from './quality.mjs';
import { recommendationIssues } from './commitments.mjs';
import { worksheetIssues } from './worksheet-checks.mjs';
import { queueForecastIssues } from './matchmaking.mjs';

export async function answerQuestion(client, material) {
  const constraints = { ...material.constraints,
    requirements: [...new Set([...(material.constraints?.requirements ?? []), ...(material.requirements ?? [])])] };
  const checks = [];
  let issues = [];
  for (let pass = 0; pass < 2; pass++) {
    const response = await client.chat({ stage: 'followup', system: loadPrompt('followup'), json: false,
      user: JSON.stringify({ ...material, requirements: constraints.requirements, requiredCorrections: issues }) });
    if (typeof response !== 'string' || !response.trim() || response.length > 12000) {
      issues = ['Write a concise, nonempty answer.'];
    } else {
      issues = [...recommendationIssues(response, material.pitch ?? '', constraints), ...worksheetIssues([response], material.worksheet)];
      if (material.matchmaking) issues.push(...queueForecastIssues(response));
      if (!issues.length) issues = await auditAnswer(client, {
        ...material, requirements: constraints.requirements, task: 'follow-up', candidate: response,
      });
    }
    checks.push({ pass: pass + 1, issues: [...issues] });
    if (!issues.length) return response.trim();
  }
  throw new QualityError(issues, checks);
}
