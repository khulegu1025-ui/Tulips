// Publishes dist/index.html to the gh-pages branch, which GitHub Pages serves.
// Run it with  npm run deploy  (that builds first). The branch holds only the built page.
import { execFileSync } from 'node:child_process';

const git = (args, input) => execFileSync('git', args, { input, encoding: 'utf8' }).trim();

try {
  git(['fetch', 'origin', 'gh-pages']);
} catch {
  // first publish: the branch doesn't exist yet
}
let parent = [];
try {
  parent = ['-p', git(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/gh-pages'])];
} catch {
  // no earlier publish to build on
}

const page = git(['hash-object', '-w', '--no-filters', 'dist/index.html']);
const empty = git(['hash-object', '-w', '--stdin'], '');
const tree = git(['mktree'], `100644 blob ${empty}\t.nojekyll\n100644 blob ${page}\tindex.html\n`);
const from = git(['rev-parse', '--short', 'HEAD']);
const commit = git(['commit-tree', tree, ...parent, '-m', `Publish the site built from ${from}`]);
git(['push', 'origin', `${commit}:refs/heads/gh-pages`]);
console.log(`Published ${commit.slice(0, 7)}. GitHub Pages shows it within a minute or two.`);
