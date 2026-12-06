// recursicachat.work_roles in site.json: the work roles an admin gives people on the RecursicaChat 2.0
// server, and the roles each new account gets. The check holds the server's own rules, so the kit
// never writes a work-roles file the server turns off. recursicachat/render.test.mjs checks the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WORK_ROLES_MAX, WORK_ROLE_MAX_LENGTH, recursicachatErrors, validate, workRoles, workRolesErrors } from "./render.mjs";

const ROLES = { roles: ["Role A", "Role B", "Role C"], new_people: ["Role A"] };

test("workRoles: the file's text, with newPeople, or null with no block", () => {
  assert.deepEqual(workRoles({ recursicachat: { work_roles: ROLES } }), { roles: ["Role A", "Role B", "Role C"], newPeople: ["Role A"] });
  assert.deepEqual(workRoles({ recursicachat: { work_roles: { roles: ["Role A"] } } }), { roles: ["Role A"], newPeople: [] }, "new_people left out: none");
  assert.deepEqual(workRoles({ recursicachat: { work_roles: { ...ROLES, unlisted: ["Role C"] } } }), { roles: ["Role A", "Role B", "Role C"], newPeople: ["Role A"], unlisted: ["Role C"] }, "unlisted, when given");
  assert.equal("unlisted" in workRoles({ recursicachat: { work_roles: { ...ROLES, unlisted: [] } } }), false, "unlisted empty: left out of the file");
  assert.equal(workRoles({ recursicachat: {} }), null);
  assert.equal(workRoles({}), null);
});

test("workRolesErrors: 1 to 32 roles, each 1 to 40 characters, each once in any case, and new_people and unlisted from roles", () => {
  assert.deepEqual(workRolesErrors({}), [], "no block: the roles are off");
  assert.deepEqual(workRolesErrors({ work_roles: ROLES }), []);
  assert.deepEqual(workRolesErrors({ work_roles: { roles: ["Role A"], new_people: [] } }), []);
  assert.deepEqual(workRolesErrors({ work_roles: { ...ROLES, unlisted: ["Role C"] } }), []);
  assert.deepEqual(workRolesErrors({ work_roles: { ...ROLES, unlisted: [] } }), []);
  assert.deepEqual(workRolesErrors({ work_roles: { roles: Array.from({ length: WORK_ROLES_MAX }, (_, i) => `Role ${i}`) } }), [], "32 roles");
  assert.deepEqual(workRolesErrors({ work_roles: { roles: ["x".repeat(WORK_ROLE_MAX_LENGTH), "y"] } }), [], "40 characters");

  const bad = (work_roles, re) => {
    const errs = workRolesErrors({ work_roles });
    assert.ok(errs.some((e) => re.test(e)), `${JSON.stringify(work_roles)}: ${errs.join(" | ")}`);
  };
  bad(["Role A"], /^recursicachat\.work_roles must be an object/);
  bad(null, /^recursicachat\.work_roles must be an object/);
  bad({ roles: ["Role A"], newPeople: ["Role A"] }, /^recursicachat\.work_roles\.newPeople is not a setting: roles, new_people and unlisted$/);
  bad({}, /^recursicachat\.work_roles\.roles must list 1 to 32 work roles/);
  bad({ roles: [] }, /^recursicachat\.work_roles\.roles must list 1 to 32 work roles/);
  bad({ roles: "Role A" }, /^recursicachat\.work_roles\.roles must list 1 to 32 work roles/);
  bad({ roles: Array.from({ length: WORK_ROLES_MAX + 1 }, (_, i) => `Role ${i}`) }, /must list 1 to 32 work roles/);
  bad({ roles: [""] }, /^recursicachat\.work_roles\.roles\[0\] must be a role's name of 1 to 40 characters/);
  bad({ roles: ["Role A", "x".repeat(WORK_ROLE_MAX_LENGTH + 1)] }, /^recursicachat\.work_roles\.roles\[1\] must be a role's name/);
  bad({ roles: [" Role A"] }, /roles\[0\] must be a role's name of 1 to 40 characters, with no space at either end/);
  bad({ roles: ["Role\nA"] }, /roles\[0\] must be a role's name/);
  bad({ roles: [7] }, /roles\[0\] must be a role's name/);
  bad({ roles: ["Role A", "Role B", "ROLE a"] }, /^recursicachat\.work_roles\.roles\[2\] "ROLE a" repeats roles\[0\]: list each role once, in any case$/);
  bad({ roles: ["Role A"], new_people: "Role A" }, /^recursicachat\.work_roles\.new_people must list roles from roles/);
  bad({ roles: ["Role A"], new_people: ["Role B"] }, /^recursicachat\.work_roles\.new_people\[0\] "Role B" is not in roles/);
  bad({ roles: ["Role A"], new_people: ["role a"] }, /new_people\[0\] "role a" is not in roles: each role a new account gets is one of roles, spelled the same way/);
  bad({ roles: ["Role A"], new_people: ["Role A", "Role A"] }, /^recursicachat\.work_roles\.new_people\[1\] "Role A" is listed twice$/);
  bad({ roles: ["Role A"], unlisted: "Role A" }, /^recursicachat\.work_roles\.unlisted must list roles from roles/);
  bad({ roles: ["Role A"], unlisted: ["Role B"] }, /^recursicachat\.work_roles\.unlisted\[0\] "Role B" is not in roles: each role kept off tasks is one of roles, spelled the same way$/);
  bad({ roles: ["Role A"], unlisted: ["Role A", "Role A"] }, /^recursicachat\.work_roles\.unlisted\[1\] "Role A" is listed twice$/);
});

test("the site check and validate run it", () => {
  assert.ok(recursicachatErrors({ site: {}, recursicachat: { work_roles: { roles: [] } } }).some((e) => /work_roles\.roles must list/.test(e)));
  assert.deepEqual(recursicachatErrors({ site: {}, recursicachat: { work_roles: ROLES } }), []);
  assert.ok(validate({ site: { public_host: "chat.example.ts.net" }, recursicachat: { work_roles: { roles: ["Role A"], new_people: ["Role B"] } } }).some((e) => /new_people\[0\]/.test(e)), "validate runs the check");
});
