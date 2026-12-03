const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('modules/membership_content.php','utf8');
const render=source.match(/function renderMembersTable\(members\) \{[\s\S]*?\n\}/)[0];
const filters=source.match(/function applyMemberFilters\(\) \{[\s\S]*?\n\}/)[0];
const nodes={
 'members-table-body':{innerHTML:''},'members-list-count':{textContent:''},
 'member-search-input':{value:''},'member-plan-filter':{value:''},'member-status-filter':{value:''}
};
const members=[
 {member_id:'one',first_name:'Anne',last_name:'Test',status:'active',membership_plan_id:'a'},
 {member_id:'two',first_name:'Per',last_name:'Test',status:'pending',membership_plan_id:'b'}
];
const context={document:{getElementById:id=>nodes[id]},allMembers:members,escapeH:v=>v||'',customerContactAttribute:v=>v,fmtDate:v=>v||''};
vm.createContext(context);vm.runInContext(render+'\n'+filters,context);
context.applyMemberFilters();assert.equal(nodes['members-list-count'].textContent,'Viser 2 av 2 medlemmer');
nodes['member-search-input'].value='anne';context.applyMemberFilters();
assert.equal(nodes['members-list-count'].textContent,'Viser 1 av 2 medlemmer');
nodes['member-search-input'].value='unknown';context.applyMemberFilters();
assert.equal(nodes['members-list-count'].textContent,'Viser 0 av 2 medlemmer');
context.allMembers=[];context.applyMemberFilters();
assert.equal(nodes['members-list-count'].textContent,'Viser 0 av 0 medlemmer');
assert(source.includes("input.type = field === 'dateofbirth' ? 'date'"),'Birth date uses date input');
assert(source.includes('if (settled || !input.reportValidity()) return;'),'Enter and blur must not submit twice');
console.log('Member counter: full, filtered, no matches, empty; date input and duplicate-save guard passed');
