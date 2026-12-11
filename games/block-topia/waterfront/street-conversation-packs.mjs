// Original dialogue adapted from the public cast biographies and Waterfront stories.
// A mech's dialogue is its crew speaking over the set.
const jack = 'all-city-bulls';
const joe = 'nomad-bears';
const nobby = 'hard-fork-rockers';
const jimmy = 'rugpull-miners';
const zarah = 'crypto-moongirls';
const danny = 'blockchain-furies';
const eddie = 'graffpunks';
const chada = 'crypto-stoned-boys';
const teddy = 'blockstars';
const berth = section => 'the-ninth-berth#' + section;

export const streetConversationPacks = [
  ['the-longest-of-three', ['sailor-bear', jack], 'waterfront', 'sailor-bear#after-the-ninth-berth', [
    'I gave you the longest crossing because the bakery relief were getting paid by arrival.',
    'You had two quicker times. I wanted the cleanest number for the board.',
    'Put up all three this time. Let the one with a sore leg choose which to trust.',
  ]],
  ['two-rests', [jack, 'sailor-bear'], 'landing', berth('the-trial-at-the-upper-landing'), [
    'I’ve left a fourth space on the board. Did you time it with the two rests?',
    'Aye. There’s a better spot for a rest if the tide’s out.',
    'Then give me a place as well as a number.',
  ], 'the-longest-of-three'],
  ['the-cabin-seat', ['police-car', 'police-robot'], 'waterfront', 'police-car#after-the-ninth-berth', [
    'A woman sat in my cabin and lost her place in the queue.',
    'I entered her under her first arrival. Could she keep that time herself?',
    'She can now. The card’s smaller than her bus pass.',
  ]],
  ['a-stamp-that-travels', ['police-car', 'police-bike'], 'crossing', 'police-car#after-the-ninth-berth', [
    'If I take her down to the crossing, will your ledger keep the number on her seat card?',
    'I’ll pass it with the arrival time. Tell her she can fold it if she wants.',
    'I will. Everyone doesn’t need to hear her name over the set.',
  ]],
  ['the-address-that-pays', ['police-robot', jimmy], 'waterfront', 'police-robot#after-the-ninth-berth', [
    'I offered the porter a commendation. He asked for the address that could pay the next helper.',
    'Did you give him our name or the depot’s?',
    'Both. I’ll write down the one that answers.',
  ]],
  ['two-pairs-of-hands', ['police-robot', 'allcity-bulls-mech'], 'waterfront', berth('the-trial-at-the-upper-landing'), [
    'Crossing count up one. Helper count up one. Where do you mark the finish?',
    'Clock first, extra hands on the other side of the slate.',
    'Give me the hours off both sides. The helper may have missed the end of his own shift.',
  ]],
  ['bread-shift-readback', ['police-bike', teddy], 'waterfront', 'police-bike#after-the-ninth-berth', [
    'The bakery crew heard “after closing” and asked whose closing you meant.',
    'I meant the landing’s. They’ll still be finishing their own shift.',
    'Give me the hour before you read it. They also asked who pays the wait.',
  ]],
  ['read-it-back-on-the-far-side', [teddy, 'police-bike'], 'crossing', 'police-bike#after-the-ninth-berth', [
    'I’ve said the hour and named the landing. What did it sound like across the bridge?',
    'Clear until you lowered the mic. You lost the bit about paid time.',
    'I’ll put that at the start of the repeat.',
  ], 'bread-shift-readback'],
  ['reverse-the-rig', [joe, 'police-bike'], 'waterfront', berth('the-north-cut-burns'), [
    'On the night of the fire you carried the message uphill. I kept the depot driver in reverse.',
    'He was asking who’d pay for his delay.',
    'The three with the stretcher came past his headlights. He could have asked them.',
  ]],
  ['the-radio-lag', ['police-bike', joe], 'crossing', 'harbor-kaiju#at-the-ninth-berth', [
    'You can still see the upper route from here. Where should the first runner stop?',
    'Far enough down the hill to turn a driver back. Leave room for a stretcher.',
    'I’ll put that on the route card and have the receiver read it back.',
  ], 'reverse-the-rig'],
  ['one-light-two-faults', ['electric-blue', 'electric-green'], 'waterfront', 'green-electric-bot#after-the-ninth-berth', [
    'I heard the fitting buzz before the garden display updated.',
    'I sampled after dusk. The sensor delay cleared. Your dark patch didn’t.',
    'Two faults on one slate, then. Can we stop calling it Blue’s Reading?',
  ]],
  ['write-the-wait', ['electric-green', 'electric-blue'], 'garden', 'green-electric-bot#after-the-ninth-berth', [
    'I’ve drawn a circle round the early time. It still looks like two closures.',
    'Write “wait for dusk cycle” beside the circle.',
    'Done. We can have an argument about the lettering after the light comes back.',
  ], 'one-light-two-faults'],
  ['reproduce-the-buzz', ['electric-blue', nobby], 'waterfront', 'blue-electric-bot#after-the-ninth-berth', [
    'I can make the fitting buzz again. I still can’t make the garden sensor lag.',
    'Good. Put the fitting on the bench and preserve Green’s reading.',
    'I’ll ask the next shift to log the sound before they guess the part.',
  ]],
  ['late-sample', ['electric-green', zarah], 'garden', 'green-electric-bot#after-the-ninth-berth', [
    'Do you want the later sample? It’s more representative when the lamps have settled.',
    'I want the earlier one as well. Someone will be walking here before it settles.',
    'I’ll mark the time in big type. The small print is losing the argument.',
  ]],
  ['a-repair-someone-can-see', ['hard-fork-rockers-mech', 'electric-blue'], 'waterfront', 'hard-fork-rockers-mech#after-the-ninth-berth', [
    'Set the bad fitting where the evening custodian can see its wear mark.',
    'Can I light it from this side? It looks like a shadow from the doorway.',
    'Stay there a minute. Let her look before we put the good one in.',
  ]],
  ['boards-and-seedlings', ['camo-bear', joe], 'waterfront', 'camo-bear#after-the-ninth-berth', [
    'I offered a turnout before I’d asked the tenant what she could move.',
    'She does seedling collections for people coming off shift.',
    'Aye. We’ll set out temporary boards. She can show us where a permanent one leaves her enough light.',
  ]],
  ['the-carrier-facing-back', ['nomad-bears-block-mech', joe], 'waterfront', 'nomad-bears-mech#after-the-ninth-berth', [
    'The one walking backwards said the ground looked firm until a heel came away.',
    'My cart test was in the dry. I had both hands to myself.',
    'Put both tests on the board. The people carrying next time deserve to see the difference.',
  ]],
  ['same-spot-at-dusk', ['camo-bear', 'electric-green'], 'garden', berth('the-dark-turn-by-the-garden'), [
    'Can you run that test late? People collect the plants after work.',
    'I can wait for the dusk cycle and leave the early time on the note.',
    'Then test with the boards down. It’s a different walk with the turnout in.',
  ]],
  ['leave-the-crate-down', ['camo-bear', 'nomad-bears-block-mech'], 'garden', 'nomad-bears-mech#after-the-ninth-berth', [
    'Leave the crate with the two carriers for this one. Your lift makes our turn look bloody easy.',
    'I’ll follow with the light. Do you want the time?',
    'Ask the one going backwards whether there was room to fall clear.',
  ]],
  ['where-does-the-walk-end', ['samurai', 'nomad-bears-block-mech'], 'waterfront', 'waterfront-samurai#after-the-ninth-berth', [
    'They hired me to the door. She wanted me to stay while she tried the key.',
    'We can put the handover on the route card as an optional stop.',
    'Give it a time and a price. She can decide before we leave the depot.',
  ]],
  ['crossing-cards', ['samurai', 'police-bike'], 'crossing', 'waterfront-samurai#after-the-ninth-berth', [
    'If someone buys company as far as the handover, where do you want their route marked?',
    'On their card. I only need to know the stair is open.',
    'Good. They can keep the rest of the walk to themselves.',
  ]],
  ['forty-minutes', ['burglar-bear', nobby], 'waterfront', 'burglar-bear#after-the-ninth-berth', [
    'The proprietor offered me extra for one key. Last time she waited forty minutes unpaid.',
    'Two keys. Both shifts watch while the apprentice tries hers.',
    'Then the next one doesn’t have to ask the proprietor to let her earn her own bloody wage.',
  ]],
  ['hold-the-handover', ['samurai', 'burglar-bear'], 'waterfront', berth('the-repair-bay-and-the-spare-key'), [
    'My client wants me beside her while she tries the spare.',
    'I’ll hold the handover open. Can she turn it without me holding the plate?',
    'Let her tell you. I’m only staying to make sure she gets the time.',
  ]],
  ['the-wrong-room', ['moongirls-mech', zarah], 'waterfront', 'moongirls-mech#after-the-ninth-berth', [
    'The lamp slip still sends us to the lower room. I nearly signed it.',
    'Strike that line once and write in the upper bay. Leave the old room legible.',
    'With both shifts looking? Fine. They’ll know why I changed it.',
  ]],
  ['the-scale-model', ['moongirls-mech', zarah], 'yard', 'moongirls-mech#after-the-ninth-berth', [
    'I’ve put both keys and a chair in the scale model. There’s still room to set the lamp down.',
    'Show it to the two people using it. One might need the chair closer to the door.',
    'I’ll bring it at handover and let them move things.',
  ], 'the-wrong-room'],
  ['look-before-the-lamp-goes-in', ['hard-fork-rockers-mech', nobby], 'waterfront', 'hard-fork-rockers-mech#after-the-ninth-berth', [
    'The incoming custodian saw a mark the old shift put down as ordinary wear.',
    'Bring the old report to the bench. I want to see both before I fit the lamp.',
    'I owe her for the extra handover time. Do I send that to you or Jimmy?',
  ]],
  ['both-handover-slips', ['hard-fork-rockers-mech', 'moongirls-mech'], 'waterfront', berth('the-repair-bay-and-the-spare-key'), [
    'I’m bringing the bad fitting upstairs. Have you got the good lamp headed the same way?',
    'It is now. Both shifts saw the room corrected.',
    'Put the two slips together when we meet at the bench. I’ve had enough missing pieces for one shift.',
  ]],
  ['hinge-the-side-without-letters', ['graff-bear', eddie], 'waterfront', 'graff-bear#after-the-ninth-berth', [
    'I was one brush stroke off covering the old sign for good. The owner offered a morning’s money.',
    'He’ll still need an arrow when we’ve moved yours off the shutter.',
    'He can pay for a board. I’ll leave room on it for a correction.',
  ]],
  ['the-last-cut-in-the-shutter', ['posh-bear', 'graff-bear'], 'waterfront', 'posh-bear#after-the-ninth-berth', [
    'Hold the brush. Under my glass there’s a cut where the old name ends.',
    'If we keep the whole letter, there’s room above it for the turn.',
    'Take it. I won’t name a salvage price while she’s deciding what to keep.',
  ]],
  ['a-copy-without-the-arrow', ['graffiti-kings-mech', 'posh-bear'], 'wall', 'graffiti-kings-mech#after-the-ninth-berth', [
    'The old signwriter wants the tracing without the emergency arrow.',
    'Of course she does. The first name was hers before the street needed directions.',
    'I’ll leave that clean copy with her and ask about the one in the album.',
  ]],
  ['put-the-lift-back-down', ['graffpunks-mech', 'graff-bear'], 'waterfront', 'graffpunks-mech#after-the-ninth-berth', [
    'Wait. Someone on the ground says we’ve got the two names in the wrong order.',
    'Bring us down then. She can tell both of us which one goes first.',
    'Coming down. I’ll read it back before I raise the platform again.',
  ]],
  ['room-for-corrections', [eddie, 'graffpunks-mech'], 'wall', berth('the-ink-that-stayed'), [
    'Have you left a strip under the arrow?',
    'A hand’s width. I could fit another credit there if you like.',
    'Put the credits where they belong. Leave the strip for whoever has to change our directions.',
  ]],
  ['her-own-tracing', ['graffiti-kings-mech', eddie], 'waterfront', 'graffiti-kings-mech#after-the-ninth-berth', [
    'We copied the old letters. I wanted to put the sheet in our travelling album.',
    'Ask her while her own copy’s already in her hand.',
    'I will. It’s a strange kind of gift if she has to lend it straight back.',
  ]],
  ['check-the-other-shutter', ['graff-bear', eddie], 'wall', 'graff-bear#after-the-ninth-berth', [
    'The first board’s up. I’d take another paid morning to check who’s under the other arrows.',
    'Ask at the shops before you start pulling rubbings. Somebody might still know the names.',
    'I’ll go with an empty folder. There’s room for a few refusals in it.',
  ], 'hinge-the-side-without-letters'],
  ['drawers-with-copper', ['gentleman-bear', danny], 'waterfront', 'gentleman-bear#after-the-ninth-berth', [
    'I can place the drawer with copper bound round the handle. She came looking for two.',
    'Take her statement without announcing the detail across the line.',
    'I’ll mark one returned and leave the other entry open.',
  ]],
  ['the-table-looks-shut', ['blockchain-furies-mech', 'gentleman-bear'], 'waterfront', 'blockchain-furies-mech#after-the-ninth-berth', [
    'I put the table out of earshot. The next person thought it was closed.',
    'Move it a little. I’ll stand where she can see me without the queue hearing her.',
    'Good. Let her choose when to come over.',
  ]],
  ['owner-permission', ['hodl-mech', danny], 'waterfront', berth('the-table-that-stayed-open'), [
    'I found smaller packets in the crate marked empty. No names on the outside.',
    'Check the intake slips with each owner. Ask before adding names.',
    'I’ll leave the crate where it is until we’ve had the last answer.',
  ]],
  ['dry-slips', ['hodl-mech', 'blockchain-furies-mech'], 'market', 'hodl-wars-mech#after-the-ninth-berth', [
    'I was short with the worker who put the packets in that crate. She’d run out of labels.',
    'Have you asked where she wrote the details down?',
    'After the last claim. She showed me. Dry slips go in the kit next time.',
  ]],
  ['no-paid-celebration', ['gentleman-bear', jimmy], 'market', 'gentleman-bear#after-the-ninth-berth', [
    'I almost congratulated her on finding one drawer. She had a whole stall to price up.',
    'Will she take the one back now? I can make a separate line for what’s missing.',
    'Yes. Leave me some space on that line.',
  ]],
  ['check-who-is-waiting', ['blockchain-furies-mech', danny], 'market', 'blockchain-furies-mech#after-the-ninth-berth', [
    'The chair’s out of earshot now. I’ve checked it from the end of the queue.',
    'Can she see the way out from where she’ll sit?',
    'She can if I turn it a little. I’ll ask where she wants it.',
  ]],
  ['clock-and-claims', ['allcity-bulls-mech', jack], 'waterfront', 'allcity-bulls-mech#after-the-ninth-berth', [
    'The depot asked if the claims-table hours had to be on the display.',
    'They’re part of the work. Keep your second column.',
    'I copied it behind the clock too. They can disagree with both copies.',
  ]],
  ['a-column-on-the-ticket', ['allcity-bulls-mech', jimmy], 'landing', berth('the-table-that-stayed-open'), [
    'Here’s the crossing time. Here’s the time she stayed for the claims table.',
    'I can pay the trial shift off that. Put both on her copy too.',
    'I’ll bring it to her before somebody rounds the whole thing down.',
  ]],
  ['lenders-note', ['jamaican-bear', 'boombox'], 'waterfront', 'jamaican-bear#after-the-ninth-berth', [
    'You can play the record when I get the lender’s note back. It’s still in the sleeve.',
    'I’ll bring it to you before I start the set. Do you want me to read the credit?',
    'Ask the lender how they want it said. I’m here to carry the record.',
  ]],
  ['let-the-street-play', ['boombox', 'jamaican-bear'], 'market', 'walking-boombox#off-duty', [
    'I left the end of this walking side empty. Hear the shoes crossing after the gulls?',
    'I heard a shift change. Would you put this one on at closing?',
    'If the people on it have a say. I’ve turned down a paid set over that before.',
  ], 'lenders-note'],
  ['twice-in-one-set', ['boombox', chada], 'waterfront', 'walking-boombox#after-the-ninth-berth', [
    'I can hear both bells on your tape. A listener coming in halfway might hear a warning.',
    'Then it belongs at the listening table where I can tell them what they’ve heard.',
    'Leave me the gap, though. The apprentice got a word in there.',
  ]],
  ['light-for-the-cables', ['blockstars-mech', teddy], 'waterfront', 'blockstars-mech#after-the-ninth-berth', [
    'The stage is lit. I’m keeping one lamp over the cable run after the last track.',
    'What if the sponsor asks why the lamp’s still on?',
    'Tell him who’s out there coiling it and when they get paid.',
  ]],
  ['sleeve-before-the-credit', ['jamaican-bear', teddy], 'market', berth('the-ten-seconds-after-the-song'), [
    'Someone saw the sleeve and asked me to lend the note for your broadcast.',
    'They can hear the record when its lender agrees. I’ll leave the note out of it.',
    'Cheers. Let the apprentice finish her question before the music comes back.',
  ]],
  ['a-pause-on-the-running-order', ['boombox', 'blockstars-mech'], 'waterfront', berth('the-ten-seconds-after-the-song'), [
    'Can the lights stay up through the gap? I want the apprentice to find the microphone.',
    'They can. There’s time for her and time for the cable crew.',
    'Good. I’ll mark the gap as part of the running order.',
  ]],
  ['the-correct-surname', ['blockstars-mech', eddie], 'market', 'blockstars-mech#after-the-ninth-berth', [
    'Someone called up a correction to a surname from the floor.',
    'Did you change the sheet while she was still there?',
    'Yes. I’d left the same sort of thing till after a show once. Took weeks to get it right.',
  ]],
  ['bag-width', ['st-patricks-bear', 'straight-outta-ghetto-bear'], 'waterfront', berth('the-first-game-after-shift'), [
    'Your bag took the whole gap where the last two had to leave.',
    'We moved the line uphill. Some lads had already got their boots warm.',
    'They can warm them again. I’ll take the finish time to the music crew.',
  ]],
  ['first-round-for-the-ground-crew', ['straight-outta-ghetto-bear', 'no-ball-games-mech'], 'waterfront', 'no-ball-games-mech#after-the-ninth-berth', [
    'Give the first round to the ones who drew the lines. They always finish after the rest of us start.',
    'Our regular said he’d walk. I nearly put him on.',
    'Let him walk a lap. We’ll leave him room to come back.',
  ]],
  ['hand-the-board-over', ['st-patricks-bear', 'police-bike'], 'crossing', 'st-patricks-day-bear#after-the-ninth-berth', [
    'The bakery shift asked me to give the last route board to them in person.',
    'I’ll pass their answer back. Can you put the new finish time on it?',
    'I’ll ask the music lot first. They should hear it from somebody who can stay and answer.',
  ]],
  ['leave-the-pitch-walkable', ['no-ball-games-mech', 'st-patricks-bear'], 'south', berth('the-first-game-after-shift'), [
    'I’ve kept two hands back to put the ground in order when the game ends.',
    'Ask them to walk the way out once with the bag. I’ll go last.',
    'Fine. Whoever has the bag gets to tell us when it’s wide enough.',
  ]],
  ['ten-minutes-off', ['straight-outta-ghetto-bear', 'gentleman-bear'], 'market', 'straight-outta-ghetto-bear#after-the-ninth-berth', [
    'She took ten minutes on the pitch, then went straight back to her wet stock.',
    'I’ve got one of her drawers. I can carry it over if she wants.',
    'I’ll show you where she’s counting. Ask before you stop her.',
  ]],
  ['the-board-at-the-other-end', ['no-ball-games-mech', 'nomad-bears-block-mech'], 'crossing', berth('the-first-game-after-shift'), [
    'The pitch board says the exit’s open. Does that still work for a loaded cart?',
    'Only if the equipment bag stays uphill when it rains.',
    'Show me where it can go while the goal’s in.',
  ]],
  ['spare-rope', ['sailor-bear', 'burglar-bear'], 'waterfront', berth('the-black-tow'), [
    'The rope on the waste launch came out of the reserve locker.',
    'Someone turned a key. They can say what was on the sheet when they did.',
    'Ask them who signed for the job. The harbour took the man carrying the sack.',
  ]],
  ['one-wake', ['sailor-bear', 'police-robot'], 'waterfront', 'harbor-nessie#the-head-in-the-channel', [
    'A brow and two humps. Could all be the one animal. I’m putting down one wake.',
    'Do you want three silhouettes recorded as separate sightings?',
    'Write where I was standing. The next watch can tell you what they saw from their steps.',
  ]],
  ['not-an-all-clear', ['sailor-bear', 'police-car'], 'landing', 'harbor-nessie#after-the-tow', [
    'The trader called the channel clear because her fish was losing ice.',
    'If she calls it again, I can offer her porter a seat until someone on watch confirms it.',
    'Put his waiting time on the card. He’s paying for her hurry either way.',
  ]],
  ['the-tow-after-the-flood', ['sailor-bear', chada], 'waterfront', 'harbor-nessie#at-the-ninth-berth', [
    'I saw the rope draw tight before the launch broke. That was weeks of talk in a second.',
    'The recording catches a knife being called for. Should I put it with the old bell tapes?',
    'Give it the night it happened. There’s a family still asking about that boat.',
  ]],
  ['claim-without-a-body', [danny, 'sailor-bear'], 'landing', 'harbor-nessie#after-the-tow', [
    'The insurer wants a body before it opens the second claim.',
    'His brother took the float back indoors. Men were already asking how much it would sell for.',
    'I’ll keep the claim open. Tell his brother when he can speak without a queue round him.',
  ]],
  ['the-voice-on-the-watch', ['police-robot', eddie], 'waterfront', 'harbor-kaiju#a-body-above-the-seawall', [
    'Do you have a name to put above the north-watch report?',
    'The clerk who called it in. The salvage boss can sell his own bloody badges.',
    'I’ll leave a space for where she was standing.',
  ]],
  ['the-marker-and-the-clerk', ['police-bike', danny], 'yard', 'harbor-kaiju#at-the-ninth-berth', [
    'Someone said the berth vanished. The watch clerk could see where the kerb gave way.',
    'Bring me her position and the office marker. Let her give the distance.',
    'I’ll carry her own words. She doesn’t need me to make them bigger.',
  ]],
  ['two-sides-of-the-counter', ['police-robot', danny], 'waterfront', berth('what-the-berth-kept'), [
    'I have a witness who remembers two beasts arriving together.',
    'Put the watch times beside the account. The launch loss and the fire have separate files.',
    'I’ll let him tell it how he remembers it. Each file can keep its own time.',
  ]],
  ['mark-the-office-wall', ['police-car', nobby], 'yard', 'harbor-kaiju#after-the-fire', [
    'I can still place where the dead worker’s office stood from the road.',
    'Put that on the insurer’s plan. Ground around it still moves.',
    'I’ll leave the engine off while you check the peg.',
  ]],
  ['watch-the-footing', ['samurai', 'sailor-bear'], 'waterfront', 'waterfront-samurai#origins-and-habits', [
    'My client says the lower steps look shorter. She’s never walked them on a wet night.',
    'Show her the mark on the stone before you quote either route.',
    'I’ll take her to the turn and ask her there. Both prices can wait.',
  ]],
  ['end-of-the-booking', ['samurai', jimmy], 'yard', 'waterfront-samurai#after-the-ninth-berth', [
    'She paid at the next crossing because I told her what the extra time would cost.',
    'Keep the slip for both legs. A contractor will call the first one a favour.',
    'She gets the first copy. I’d rather her employer came to me for the second.',
  ]],
  ['who-signs-for-the-set', ['blockstars-mech', jimmy], 'yard', 'blockstars-mech#after-the-ninth-berth', [
    'I need permission to keep a lamp over the load-out until the road clears.',
    'Put the lamp in the cost and put the crew hours below it.',
    'Fair. If the sponsor cuts one, he can tell us which in person.',
  ]],
  ['under-the-canvas', ['hodl-mech', 'police-car'], 'landing', 'hodl-wars-mech#after-the-ninth-berth', [
    'These packets under the canvas were moved out of standing water. Intake still says empty.',
    'I can hold the papers in the cabin while you count. Do you want me to read names?',
    'Read me the slip numbers. The people can give their names at the table.',
  ]],
  ['pilot-off-the-bridge', ['nomad-bears-block-mech', 'police-bike'], 'crossing', 'nomad-bears-mech#after-the-ninth-berth', [
    'I can mark the new turnout. I want a second way on the card before I paint it.',
    'Show me where it comes out. I’ll ask the next carrier to read the turn back to me.',
    'Leave the first marker up until you’ve heard them.',
  ]],
  ['the-second-shelf', ['gentleman-bear', 'posh-bear'], 'waterfront', 'gentleman-bear#after-the-ninth-berth', [
    'I’m putting in a second shelf for parts people recognise after a claim’s been written.',
    'Put it where the customer can see it before you tell them a price.',
    'I’ll keep a chair at the end. Some will be looking for the other half.',
  ]],
  ['two-dry-sheets', ['graffiti-kings-mech', 'graffpunks-mech'], 'waterfront', berth('the-ink-that-stayed'), [
    'I have a clean tracing and one with the old arrow marked on tracing film.',
    'I’ll carry the second up the lift. Give the clean sheet to the person whose letters they are.',
    'She can have both if she wants them. I’ve got another dry sleeve.',
  ]],
  ['where-the-board-stops', ['posh-bear', eddie], 'wall', 'posh-bear#after-the-ninth-berth', [
    'The repair estimate covers the sign. It doesn’t cover putting it back in the place people know.',
    'Put that in the cost. I’ll leave the board removable if she wants the whole shutter back.',
    'I’ll keep the estimate on the ground till she’s seen it.',
  ]],
  ['it-moves-after-dusk', ['electric-blue', 'moongirls-mech'], 'garden', 'blue-electric-bot#after-the-ninth-berth', [
    'The edge of the shadow gets here before the timer expects it.',
    'Leave me the shadow line and the fitting number. I can give both to the night shift.',
    'I’ll put the fitting at eye level. The other one can sit beside your time.',
  ]],
  ['behind-the-stage-at-closing', ['electric-green', 'blockstars-mech'], 'waterfront', 'blockstars-mech#after-the-ninth-berth', [
    'Your stage lamp takes a moment to settle. Shall I put a second test on the slate?',
    'If you’re here anyway. The light the cable crew uses is the one I need to check.',
    'I’ll keep the test running till they walk it.',
  ]],
  ['the-queue-after-a-set', ['boombox', 'police-car'], 'market', 'police-car#after-the-ninth-berth', [
    'I can play something soft while your passenger waits. Does she want the company?',
    'She wants to keep her number. I’ll ask about music after I’ve given it to her.',
    'I can wait. Tell her there’s a quiet side to the record.',
  ]],
  ['the-last-bag-off', ['straight-outta-ghetto-bear', 'camo-bear'], 'south', berth('the-first-game-after-shift'), [
    'The bag cut off the way out last time. Where can I set it down?',
    'Past the boards. The tenant’s got plants waiting for people who finish late.',
    'Show me the edge she needs. I’ll take the kit a bit farther uphill.',
  ]],
  ['three-people-count-as-three', ['police-car', joe], 'waterfront', 'police-car#after-the-ninth-berth', [
    'I can give three people a dry wait inside. Will I lose their order if the line moves?',
    'Let them keep their cards. Ask the person behind them to hold the space.',
    'Right. People ought to stay on the list when they sit down.',
  ]],
  ['the-note-from-the-sleeve', ['jamaican-bear', 'gentleman-bear'], 'market', 'jamaican-bear#after-the-ninth-berth', [
    'If you find a record sleeve with the note out, you know who to call.',
    'Will the lender know the handwritten line across the front?',
    'Ask them. I wouldn’t read it over the counter unless they said to.',
  ]],
  ['two-lines-on-the-watch-sheet', ['sailor-bear', 'police-robot'], 'waterfront', 'harbor-nessie#the-head-in-the-channel', [
    'There’s a dark line moving past the marker. See what comes up in front of it?',
    'I’ve logged one direction of travel and where we’re standing.',
    'Cheers. Give it room to go by. We can compare notes from the next step.',
  ], null, 'nessie'],
  ['clear-the-way-home', ['police-bike', joe], 'waterfront', 'harbor-kaiju#the-offshore-walk-and-the-fire', [
    'Harbor watch has raised the Kaiju warning. Can you take a person uphill from here?',
    'I can. Give me a few steps’ lead and keep the middle clear.',
    'I’ll take anyone behind you as far as the next turn.',
  ], null, 'kaiju'],
  ['ground-before-lamps', [nobby, 'hard-fork-rockers-mech'], 'yard', 'harbor-kaiju#after-the-fire', [
    'If the warning sounds again, check whether the kerb has moved before you trust the lights.',
    'I’ll leave the lift uphill. The old bench went off level before the lamp went out.',
    'Come to the road with me. We’re done trying to price that apron in the dark.',
  ], null, 'kaiju'],
  ['the-whole-range', ['allcity-bulls-mech', 'sailor-bear'], 'waterfront', 'sailor-bear#after-the-ninth-berth', [
    'I can fit three times under the clock. Which one goes first?',
    'The one for anybody who needs to stop halfway.',
    'All right. I’ll leave the fast time where the slow carrier can see it too.',
  ]],
  ['keep-the-bench-in-use', ['hard-fork-rockers-mech', jimmy], 'waterfront', 'nobby#a-fork-that-earned-its-rent', [
    'I can move the old bench when we open the second bay. Who’s paying the shift to move it?',
    'Give me a date and a set of names. And keep one bench working while the other’s in the air.',
    'Bring the sheet to Den. She’s done more repairs on it than either of us.',
  ]],
  ['a-test-from-either-side', ['burglar-bear', 'moongirls-mech'], 'waterfront', berth('the-repair-bay-and-the-spare-key'), [
    'I’ve tried the lock from both sides. Do the two shifts have a dry place to leave their copy?',
    'Two hooks by the bench. I’ll ask them to try the height while we’re there.',
    'Good. It’s a spare key. People should be able to get at the thing.',
  ]],
  ['old-board-new-room', ['graffiti-kings-mech', 'boombox'], 'waterfront', 'graffiti-kings-mech#after-the-ninth-berth', [
    'Want to show a tracing while you play the empty-workshop tape?',
    'Ask whose lettering’s on the sheet first. The tape came with conditions too.',
    'We can leave both in their sleeves and have a cup of tea.',
  ]],
  ['credit-before-the-hoist', ['graffpunks-mech', 'blockstars-mech'], 'waterfront', berth('the-ink-that-stayed'), [
    'Before we lift the board, play the corrected credits back once.',
    'I’ll read them from the ground. People need to hear them while they can still speak up.',
    'Leave my lift off till they’ve finished.',
  ]],
  ['borrow-the-chair', ['blockchain-furies-mech', 'police-car'], 'waterfront', 'blockchain-furies-mech#after-the-ninth-berth', [
    'My table looks closed from the queue. Can we borrow your spare seat?',
    'I can bring a folding chair. Someone sitting in the cabin lost their turn once.',
    'Set it beside the table. She can see who’s next from there.',
  ]],
  ['two-hands-for-the-box', ['hodl-mech', 'nomad-bears-block-mech'], 'waterfront', 'hodl-wars-mech#after-the-ninth-berth', [
    'Read the top slip while I get hold of this crate. It was listed empty once already.',
    'There’s a second set of initials under the fold. Want me to check with the last carrier?',
    'Please. The pallet can miss a run. Somebody put half a shift into keeping this lot dry.',
  ]],
  ['a-finish-time-teddy-can-read', ['st-patricks-bear', teddy], 'waterfront', 'st-patricks-day-bear#after-the-ninth-berth', [
    'Give me a real finish time before I ask the late music lot when they’re coming.',
    'If the players clear the kit, I can give them ten minutes to soundcheck.',
    'I’ll tell both crews while they can still change their minds.',
  ]],
  ['goal-line-on-the-wet-side', ['no-ball-games-mech', joe], 'waterfront', berth('the-first-game-after-shift'), [
    'Will this leave you a way around the pitch when the tide comes up?',
    'Move the bag uphill. The line can stay as long as it’s only paint.',
    'I’ll tell the kit crew. They can pick a dry place before they go on.',
  ]],
  ['dont-play-the-gulls-over-it', ['jamaican-bear', chada], 'island', 'walking-boombox#off-duty', [
    'The Boombox left a blank end on this side. Would you fill it with the old rain tape?',
    'Walk another ten steps first. You can hear the gulls without my help.',
    'Fair. I’ll leave the end as it is.',
  ]],
  ['one-available-frontage', ['camo-bear', 'police-car'], 'waterfront', 'camo-bear#after-the-ninth-berth', [
    'The tenant’s collecting seedlings after work. Can you leave her this bit at the turn?',
    'I can stop after the boards. Anyone waiting in the cabin keeps their place on the card.',
    'Thanks. She needs to get two trays out without stepping into the road.',
  ]],
  ['leave-the-nomination-blank', ['police-robot', 'no-ball-games-mech'], 'south', 'police-robot#after-the-ninth-berth', [
    'Would your porter take a commendation for getting that gear back?',
    'Ask if the time is paid. I think that’s what he wants to know.',
    'I’ll ask him. The certificate can stay blank until I’ve heard the answer.',
  ]],
  ['the-key-on-blue-string', ['burglar-bear', 'gentleman-bear'], 'waterfront', 'burglar-bear#off-duty', [
    'The theatre wants the useless key on the blue string. Have you got a label for it?',
    'I have the name of the woman who had to give it back.',
    'Keep her name with you. Write “the blue key” on the prop. They’ll find it in the dark.',
  ]],
  ['the-tea-corner', ['police-bike', joe], 'garden', 'police-bike#off-duty', [
    'I took the curve slowly enough to keep my tea upright.',
    'Until you hit the second wheel rut. I saw your saddlebag steam.',
    'You could have said something before I took the lid off.',
  ]],
  ['first-screw-on-the-left', ['police-car', 'electric-blue'], 'waterfront', 'police-car#off-duty', [
    'Can you get some light under the dash? This loose screw has to fit somewhere.',
    'First hole on the left. There’s another one in the cup holder.',
    'That’s where I told the next passenger to put their tea. Give it here.',
  ]],
  ['flood-invoice-green', ['graffpunks-mech', 'graff-bear'], 'wall', 'graffpunks-mech#off-duty', [
    'I finally matched that awful green on the old colour card.',
    'Take it under the yellow lamp before you give it a name.',
    'Already done. It’s called Flood Invoice because nobody wants it on their wall.',
  ]],
  ['the-stitched-elbow', ['posh-bear', 'gentleman-bear'], 'waterfront', 'posh-bear#off-duty', [
    'Can you tell which repair here followed the first one on my elbow?',
    'The dark stitch has gone through both. Is this an appraisal or am I allowed to drink my tea?',
    'Drink it. I’ll find the person who did that stitch and ask what I owe.',
  ]],
  ['domino-in-a-paper-cup', ['camo-bear', danny], 'garden', 'camo-bear#off-duty', [
    'I put the last of my seedlings in a cup with the grower’s name on it.',
    'You left a double six in the bottom. Were you planning to win next week?',
    'I was planning to give you the seedlings. Keep the bloody cup.',
  ]],
  ['the-cardboard-clerk', ['moongirls-mech', 'graffiti-kings-mech'], 'waterfront', 'moongirls-mech#off-duty', [
    'I’m making a model of the evening count room. I’ve run out of card for the chair.',
    'I have some offcuts from tracing the old sign. Do you want the blank edge?',
    'Yes. The chair’s the part you’d miss if I left it out.',
  ]],
  ['bookmarks-at-the-table', ['samurai', 'sailor-bear'], 'island', 'waterfront-samurai#off-duty', [
    'I left parcel-paper bookmarks at your table.',
    'Someone used one as a sail. Their little dockwood hull is still afloat.',
    'Put my name on the bookmark when it comes back. I want to see how it got on.',
  ]],
  ['a-patched-ball', ['straight-outta-ghetto-bear', 'no-ball-games-mech'], 'south', 'no-ball-games-mech#off-duty', [
    'This is the ball I swapped you for a marking brush. Is it still any good?',
    'Look where the patch is worn. It gets a run every time we play on stone.',
    'I still say I got the better deal. Can I have first kick?',
  ]],
  ['song-for-a-drying-sleeve', ['jamaican-bear', 'boombox'], 'waterfront', 'jamaican-bear#off-duty', [
    'Pick me the song you think I’d never play while this sleeve dries.',
    'You said that last time and then you sang along under your breath.',
    'Put it on again. See if you can prove it.',
  ]],
];

export const crewConversationPacks = [
  ['crew-first-turn', ['crew:0', 'crew:1'], 'arrival', berth('an-island-with-a-shift-change'), [
    'First time off the dock? Find Lumina’s blue lantern. The lane’s above it.',
    'Put that on the arrival board. Half the people who ask have both hands full.',
    'I’ll put the lantern first and the prose underneath.',
  ]],
  ['crew-chipped-number', ['crew:1', 'crew:0'], 'arrival', berth('an-island-with-a-shift-change'), [
    'The chipped nine’s still over the service door. The official grid changed ages ago.',
    'Leave it. I’ve never heard anybody ask for the new number.',
    'I’ll repaint around it. Let somebody who works here decide what the new board says.',
  ]],
  ['crew-trial-breakdown', ['crew:0', 'crew:1'], 'arrival', berth('the-trial-at-the-upper-landing'), [
    'They paid for one trial shift. A person could make the crossing and still come out of it unpaid.',
    'Who was counting the porters?',
    'Jimmy counted hours. Next time I mark the shift column before I mark the route.',
  ]],
  ['crew-leave-a-turnout', ['crew:1', 'crew:0'], 'arrival', berth('the-dark-turn-by-the-garden'), [
    'A cart got around the garden turn. The pair with the crate couldn’t.',
    'Leave space for someone walking backwards. They can’t see the boards.',
    'I’ll ask them to try it before we call the route open.',
  ]],
  ['crew-dont-cover-a-name', ['crew:0', 'crew:1'], 'arrival', berth('the-ink-that-stayed'), [
    'Eddie’s flood arrow went across the end of an old sign.',
    'Graff put the brush down in time. There’s a removable arrow now.',
    'Leave the bottom strip empty. It’s there for the next shift to write on.',
  ]],
  ['crew-two-people-two-keys', ['crew:1', 'crew:0'], 'arrival', berth('the-repair-bay-and-the-spare-key'), [
    'I’ve got two boxes for the repair bay keys on this handover sheet.',
    'Give the people using them time to try both. The old sheet only proved a key existed.',
    'Right. I’ll leave the boxes blank until I’ve seen the door open.',
  ]],
  ['crew-anonymous-balances', ['crew:0', 'crew:1'], 'arrival', berth('a-hearing-beside-the-ice'), [
    'Danny’s board still has sums from the flood. The repair fund ran out.',
    'How will a stallholder know which one is hers?',
    'Danny has the slips. Her customers can see the sum owed without finding her name.',
  ]],
  ['crew-ten-seconds', ['crew:1', 'crew:0'], 'arrival', berth('the-ten-seconds-after-the-song'), [
    'Leave a gap after the record. The apprentice got her question on air last time.',
    'About how long she had to stay through closing?',
    'About whether she had to at all. Give her the mic before the next announcement.',
  ]],
  ['crew-first-game', ['crew:0', 'crew:1'], 'arrival', berth('the-first-game-after-shift'), [
    'They put the pitch one line uphill after the bag filled the exit.',
    'Did the league get the first round?',
    'The closing crew did. The league could wait long enough to take its boots off.',
  ]],
  ['crew-the-black-tow', ['crew:1', 'crew:0'], 'arrival', berth('the-black-tow'), [
    'Sailor saw the rope go tight. The launch still had its lamp on.',
    'Did the second man get to the float?',
    'His mate did. Leave the other entry open. His brother’s still asking.',
  ]],
  ['crew-the-north-apron', ['crew:0', 'crew:1'], 'arrival', berth('the-north-cut-burns'), [
    'The Kaiju came up the north bank. You can still hear people saying the berth went under.',
    'Let the watch clerk point at the office. She was there when it burned.',
    'I’ll keep that place separate from the launch on the claims map.',
  ]],
  ['crew-the-radio-first', ['crew:1', 'crew:0'], 'arrival', berth('what-the-berth-kept'), [
    'First money after the hearing went on the night watch’s wages and a new radio.',
    'What are we telling people about the lower walk?',
    'Still shut. Send them uphill before they’ve carried a load all the way to the steps.',
  ]],
  ['crew-read-it-from-down-here', ['crew:0', 'crew:1'], 'arrival', 'eddie-stax#the-paint-that-counted-feet', [
    'Come down to this end. I want to see if the arrow still tells you where to turn.',
    'I can see the arrow. I can’t read the date from here.',
    'Put the date lower. We can leave the old sign where we found it.',
  ], 'crew-dont-cover-a-name'],
  ['crew-shelter-wage', ['crew:1', 'crew:0'], 'arrival', 'nine-toes-joe#a-route-someone-else-can-take', [
    'Joe’s shelter plan is back on the board. Who opens it when he’s away?',
    'Two paid relief guides, if the depot agrees.',
    'Then leave their hours in the estimate. The timber can wait till we know.',
  ]],
];
