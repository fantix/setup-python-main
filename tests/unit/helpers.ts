// Sets action inputs the way the runner does, through INPUT_* variables.
// Returns a function that removes them again.
export const DEFAULT_INPUTS: Record<string, string> = {
  architecture: '',
  freethreaded: 'false',
  cache: '',
  'cache-dependency-path': '',
  'pip-version': '',
  'update-environment': 'true',
  token: ''
};

export function setInputs(inputs: Record<string, string> = {}): () => void {
  const all = {...DEFAULT_INPUTS, ...inputs};
  const names = Object.keys(all).map(name => `INPUT_${name.toUpperCase()}`);
  for (const [name, value] of Object.entries(all)) {
    process.env[`INPUT_${name.toUpperCase()}`] = value;
  }
  return () => {
    for (const name of names) {
      delete process.env[name];
    }
  };
}
