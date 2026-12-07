# Keep the product documentation updated
docs/index.md

# Unit tests are required for all components
Every component (server utilities, API handlers, agent modules, MCP server tools, shared helpers) must have unit tests.
Tests live in `tests/` and run with `npm test` (vitest); use `npm run test:watch` while iterating.

# Follow test driven development
When creating a component:
1. Define the main test case and the alternative test cases (edge cases, error paths, boundary conditions).
2. Write those tests first, while they fail.
3. When the failing tests are ready, start writing the code to make the tests pass.

A component is not complete until its tests exist and pass. When modifying a component, extend or adjust its tests in the same change.


# Create a branch for every change in the code. 
- Add any changes to the branch
- Push the changes to the remote repository for review.
commit messages must begin with:
- feature: if they are a new feature
- bugfix: if they are a bug fix
- secfix: if they are a security fix
- refactor: if they are a refactoring of the code
- config: if they only add or change configuration files
- docs: if they only create or update documentation
Never commit changes to main
Only merge into main when requested by the operator