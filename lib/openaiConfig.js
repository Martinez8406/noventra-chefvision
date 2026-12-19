// Read at request time: the local server loads .env.local after module imports.
function getOpenAIModel() {
  return process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
}

export function getOpenAIChatOptions() {
  return { model: getOpenAIModel(), reasoning_effort: 'none' };
}

export function getOpenAIResponsesOptions() {
  return { model: getOpenAIModel(), reasoning: { effort: 'none' } };
}
