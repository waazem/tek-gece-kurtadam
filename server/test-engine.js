const assert = require('assert');
const engine = require('./gameEngine');

function makeRoomWithRoles(names, roleList) {
  const { room, hostId } = engine.createRoom(names[0]);
  for (let i = 1; i < names.length; i++) {
    engine.addOrReconnectPlayer(room, names[i]);
  }
  room.selectedRoles = [...roleList];
  engine.startGame(room);
  return { room, hostId };
}

// Helper to override deal deterministically for unit tests
function forceDeal(room, playerRoles, centerCards) {
  room.players.forEach((p, i) => {
    p.initialRole = playerRoles[i];
    p.currentRole = playerRoles[i];
    p.doppelgangerCopiedRole = null;
    p.nightInfo = [];
    p.nightActionDone = false;
    p.voteTargetId = null;
  });
  room.centerCards = [...centerCards];
  room.nightLog = [];
  room.phase = 'night';
  room.nightStepIndex = -1;
}

function advanceToStep(room, stepId) {
  while (room.nightStepIndex < room.nightQueue.length) {
    const res = engine.advanceNightStep(room);
    if (res.done) throw new Error(`Step ${stepId} never reached`);
    if (res.step.stepId === stepId) return res;
  }
}

console.log('1) Testing Robber + Troublemaker swap order...');
{
  const { room } = makeRoomWithRoles(
    ['Ali', 'Veli', 'Ayşe', 'Fatma'],
    ['werewolf', 'robber', 'troublemaker', 'villager', 'seer', 'drunk', 'insomniac']
  );
  // Ali=werewolf, Veli=robber, Ayşe=troublemaker, Fatma=villager
  forceDeal(room, ['werewolf', 'robber', 'troublemaker', 'villager'], ['seer', 'drunk', 'insomniac']);

  advanceToStep(room, 'robber');
  const robRes = engine.performNightAction(room, room.players[1].id, { targetPlayerId: room.players[0].id });
  assert(robRes.revealMessage.includes('Kurtadam'));
  // Now Ali=robber, Veli=werewolf
  assert.strictEqual(room.players[0].currentRole, 'robber');
  assert.strictEqual(room.players[1].currentRole, 'werewolf');

  advanceToStep(room, 'troublemaker');
  // Troublemaker swaps Veli (werewolf) and Fatma (villager)
  engine.performNightAction(room, room.players[2].id, {
    targetPlayerIds: [room.players[1].id, room.players[3].id]
  });
  assert.strictEqual(room.players[1].currentRole, 'villager');
  assert.strictEqual(room.players[3].currentRole, 'werewolf');

  // Voting: everyone votes for Fatma (who is now werewolf)
  room.phase = 'voting';
  engine.castVote(room, room.players[0].id, room.players[3].id);
  engine.castVote(room, room.players[1].id, room.players[3].id);
  engine.castVote(room, room.players[2].id, room.players[3].id);
  engine.castVote(room, room.players[3].id, room.players[0].id);

  const results = engine.resolveResults(room);
  assert.deepStrictEqual(results.winningTeams, ['village']);
  assert.strictEqual(results.players[3].eliminated, true);
  assert.strictEqual(results.players[3].won, false);
  assert.strictEqual(results.players[1].won, true); // Veli started robber, became wolf, then villager -> wins with village!
}

console.log('2) Testing all-1-vote = nobody dies & no wolves in play...');
{
  const { room } = makeRoomWithRoles(
    ['A', 'B', 'C'],
    ['werewolf', 'werewolf', 'seer', 'robber', 'troublemaker', 'villager']
  );
  // All wolves in center
  forceDeal(room, ['seer', 'robber', 'troublemaker'], ['werewolf', 'werewolf', 'villager']);
  room.phase = 'voting';
  engine.castVote(room, room.players[0].id, room.players[1].id);
  engine.castVote(room, room.players[1].id, room.players[2].id);
  engine.castVote(room, room.players[2].id, room.players[0].id);

  const results = engine.resolveResults(room);
  assert.strictEqual(results.noOneDiedRule, true);
  assert.deepStrictEqual(results.eliminatedIds, []);
  assert.deepStrictEqual(results.winningTeams, ['village']);
}

console.log('3) Testing Hunter chain kill eliminates a werewolf...');
{
  const { room } = makeRoomWithRoles(
    ['HunterP', 'WolfP', 'VillagerP', 'VillagerQ'],
    ['hunter', 'werewolf', 'villager', 'villager', 'seer', 'robber', 'troublemaker']
  );
  forceDeal(room, ['hunter', 'werewolf', 'villager', 'villager'], ['seer', 'robber', 'troublemaker']);
  room.phase = 'voting';
  // Villagers accidentally vote HunterP out, HunterP votes WolfP
  engine.castVote(room, room.players[0].id, room.players[1].id);
  engine.castVote(room, room.players[1].id, room.players[0].id);
  engine.castVote(room, room.players[2].id, room.players[0].id);
  engine.castVote(room, room.players[3].id, room.players[0].id);

  const results = engine.resolveResults(room);
  assert.strictEqual(results.hunterKills.length, 1);
  assert(results.eliminatedIds.includes(room.players[1].id));
  assert.deepStrictEqual(results.winningTeams, ['village']);
}

console.log('4) Testing Tanner + Werewolf tie...');
{
  const { room } = makeRoomWithRoles(
    ['TannerP', 'WolfP', 'V1', 'V2'],
    ['tanner', 'werewolf', 'villager', 'villager', 'seer', 'robber', 'troublemaker']
  );
  forceDeal(room, ['tanner', 'werewolf', 'villager', 'villager'], ['seer', 'robber', 'troublemaker']);
  room.phase = 'voting';
  engine.castVote(room, room.players[0].id, room.players[1].id);
  engine.castVote(room, room.players[1].id, room.players[0].id);
  engine.castVote(room, room.players[2].id, room.players[0].id);
  engine.castVote(room, room.players[3].id, room.players[1].id);

  const results = engine.resolveResults(room);
  assert.strictEqual(results.eliminatedIds.length, 2);
  assert(results.winningTeams.includes('tanner'));
  assert(results.winningTeams.includes('village'));
  assert(!results.winningTeams.includes('werewolf'));
}

console.log('5) Testing Minion solo win when no wolves in play...');
{
  const { room } = makeRoomWithRoles(
    ['MinionP', 'V1', 'V2'],
    ['minion', 'villager', 'villager', 'werewolf', 'werewolf', 'seer']
  );
  forceDeal(room, ['minion', 'villager', 'villager'], ['werewolf', 'werewolf', 'seer']);
  room.phase = 'voting';
  engine.castVote(room, room.players[0].id, room.players[1].id);
  engine.castVote(room, room.players[1].id, room.players[2].id);
  engine.castVote(room, room.players[2].id, room.players[1].id);

  const results = engine.resolveResults(room);
  assert.deepStrictEqual(results.winningTeams, ['minion']);
  assert.strictEqual(results.players[0].won, true);
  assert.strictEqual(results.players[1].won, false);
}

console.log('6) Testing Doppelgänger copying Seer and Insomniac...');
{
  const { room } = makeRoomWithRoles(
    ['DopP', 'SeerP', 'WolfP', 'InsP'],
    ['doppelganger', 'seer', 'werewolf', 'insomniac', 'villager', 'robber', 'troublemaker']
  );
  forceDeal(room, ['doppelganger', 'seer', 'werewolf', 'insomniac'], ['villager', 'robber', 'troublemaker']);

  advanceToStep(room, 'doppelganger');
  const d1 = engine.performNightAction(room, room.players[0].id, { targetPlayerId: room.players[1].id });
  assert.strictEqual(d1.needsSubAction, true);
  assert.strictEqual(room.players[0].doppelgangerCopiedRole, 'seer');
  const d2 = engine.performNightAction(room, room.players[0].id, {
    mode: 'player',
    targetPlayerId: room.players[2].id
  });
  assert(d2.revealMessage.includes('Kurtadam'));
}

console.log('ALL 6 ONUW ENGINE TEST SUITES PASSED ✅');
