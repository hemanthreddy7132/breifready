import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { checkDockerContext, parseDockerfile } from '../scripts/check-docker-context.mjs';

const root = path.resolve(__dirname, '..');
const dockerfile = readFileSync(path.join(root, 'Dockerfile'), 'utf8');

describe('Dockerfile copies every file the build and server import', () => {
  it('passes for the current Dockerfile', () => {
    const res = checkDockerContext(root);
    expect(res.problems).toEqual([]);
  });

  it('catches the failure that broke the 8df1047 deploy (results.json not copied)', () => {
    const old = dockerfile.replace(/^COPY benchmark\/results\.json.*$/m, '');
    expect(checkDockerContext(root, old).problems).toContain(
      'build stage imports benchmark/results.json, but the Dockerfile does not COPY it into that stage'
    );
  });

  it('catches a runtime import the image would miss', () => {
    const noValidator = dockerfile.replace(/^COPY src\/engine\/validator\.js.*$/m, '');
    expect(checkDockerContext(root, noValidator).problems.some((p) => p.startsWith('runtime stage imports src/engine/validator.js'))).toBe(true);
  });

  it('catches public/ (robots.txt) missing from the build stage', () => {
    const noPublic = dockerfile.replace(/^COPY public .*$/m, '');
    expect(checkDockerContext(root, noPublic).problems).toContain(
      'build stage: Vite copies public/ into the build, but the Dockerfile does not COPY public'
    );
  });

  it('catches the questionnaire limits module missing from the runtime stage', () => {
    const noLimits = dockerfile.replace(/^COPY src\/engine\/questionnaireLimits\.js.*$/m, '');
    expect(checkDockerContext(root, noLimits).problems).toContain(
      'runtime stage imports src/engine/questionnaireLimits.js, but the Dockerfile does not COPY it into that stage'
    );
  });

  it('a <script src="/theme.js"> served from public/ needs the build stage to copy public/', () => {
    expect(readFileSync(path.join(root, 'index.html'), 'utf8')).toContain('<script src="/theme.js"></script>');
    expect(checkDockerContext(root).problems).toEqual([]); // resolved from public/, not reported as missing
    const noPublic = dockerfile.replace(/^COPY public .*$/m, '');
    const problems = checkDockerContext(root, noPublic).problems;
    expect(problems.some((p) => p.includes('public/theme.js'))).toBe(true);
  });

  it('parses COPY sources per stage and skips COPY --from', () => {
    const stages = parseDockerfile('FROM a AS b\nCOPY x y ./\nFROM c\nCOPY --from=b /app/dist ./dist\nCOPY server ./server\n');
    expect(stages.map((s) => s.copies)).toEqual([['x', 'y'], ['server']]);
  });
});
