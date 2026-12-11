// Original exchanges for the map, adapted from the public article or section on each entry.
// Row: scene ID, speakers in turn order, place, Wiki slug/anchor, dialogue, optional preceding scene.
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

export const factionConversationPacks = [
  ['the-slowest-crossing', [jack, joe], 'waterfront', berth('the-trial-at-the-upper-landing'), [
    'Sailor gave me the slowest crossing time. It looked bloody awful on my board.',
    'That was the load with another pair of hands on it. Try carrying it on your own.',
    'I’ll leave the time up. Put the two names next to it.',
  ]],
  ['two-clocks', [jack, nobby], 'waterfront', 'jack-the-bull#the-heat-he-kept-rerunning', [
    'I reran a qualifier once. Same carts, same track. Less grip by the second heat.',
    'Then take the grip reading before you bring anybody back to the line.',
    'And let the other coach hold the clock. I can manage that much.',
  ]],
  ['sponsor-money', [jimmy, jack], 'waterfront', 'jimmy-rugpull#receipts-from-the-night-shift', [
    'The porters heard you announce tonnage. I’d booked them on money that hadn’t arrived.',
    'I remember. You gave me twenty minutes to find my backer.',
    'You found him. Next time I want the money before the microphone.',
  ]],
  ['what-the-count-misses', [zarah, jack], 'waterfront', berth('the-trial-at-the-upper-landing'), [
    'The depot paid for one shift at the upper landing. They wanted a count of who got across.',
    'My clock could give them that before dinner.',
    'And the people who turned back? I need room for them on the sheet.',
  ]],
  ['the-second-column', [danny, jack], 'waterfront', berth('the-table-that-stayed-open'), [
    'A worker stayed late so her colleague could speak to me. Your clock had already stopped.',
    'We put the claims-table hours in a second column. Jimmy paid the shift.',
    'Good. Leave that column on the board for the next one.',
  ]],
  ['names-on-the-board', [jack, eddie], 'waterfront', 'jack-the-bull#nine-names-at-the-top-of-the-bill', [
    'I put my name at the top of the new results board again.',
    'What were you doing while the crew put the bollards out?',
    'Looking for a pen. Give me the eraser first.',
  ]],
  ['outside-the-frame', [jack, chada], 'waterfront', 'jack-the-bull#what-he-does-off-the-clock', [
    'Watch the edge of this racing tape. Someone loses a cart just outside the frame.',
    'I heard a second pair of shoes double back before the crowd cheered.',
    'Wind it back. I want to see who came off the track to help.',
  ]],
  ['cut-the-show', [teddy, jack], 'waterfront', 'teddy-boi-jones#the-night-the-lights-went-out', [
    'I cut your exhibition feed when Zarah shut the lower walk.',
    'I spent half a minute looking for someone to shout at. Where did you find the directions?',
    'Eddie’s wall. I read them slower the second time. People had to carry things.',
  ]],
  ['the-wheel-width', [joe, nobby], 'waterfront', berth('the-dark-turn-by-the-garden'), [
    'My cart took the garden bend in the dry. The pair with the depot crate couldn’t get round it.',
    'Bring the crate for the next trial. I’ll measure with both carriers hanging on.',
    'Leave room for one to set it down without blocking the turn.',
  ]],
  ['the-guide-wage', [joe, jimmy], 'waterfront', 'nine-toes-joe#a-route-someone-else-can-take', [
    'I need two relief guides. Someone to walk people home when I’m out of the district.',
    'Give me their hours, including the walk back after the last passenger.',
    'Put the wet-weather rate on the same page. They’ll be out in it twice.',
  ]],
  ['gauge-and-boot', [zarah, joe], 'waterfront', 'zarah8#first-light-at-the-ninth-berth', [
    'The gauge came back from a power cut showing exactly what it had before.',
    'The oily line on the stone didn’t go back down with it.',
    'I want a second person to walk the whole inspection with me. Bring your boots.',
  ]],
  ['three-at-the-stretcher', [joe, danny], 'waterfront', berth('the-north-cut-burns'), [
    'I stood in the depot driver’s headlights. Three people came through with the stretcher.',
    'Could you see the freight office from there?',
    'Only the road. Put the watch clerk down for the office. She had the angle.',
  ]],
  ['arrows-in-the-rain', [joe, eddie], 'waterfront', 'nine-toes-joe#the-way-above-the-water', [
    'On flood night I walked your new turn twice with a load.',
    'Which arrow did you see first, the one on the turn or the one up the wall?',
    'The turn. A person carrying a crate hasn’t got much sky in their view.',
  ]],
  ['quiet-return', [chada, joe], 'waterfront', 'nine-toes-joe#the-quiet-return-with-two-teapots', [
    'Would you leave the recorder on or off for a Quiet Return?',
    'Off for mine. Tell my cousin I’m on the way, though. I made her wait three evenings once.',
    'I can do that without keeping a tape of it.',
  ]],
  ['the-way-home-on-air', [teddy, joe], 'waterfront', 'teddy-boi-jones#the-night-the-lights-went-out', [
    'I’ll read the alternate route twice. How long do you want between repeats?',
    'Long enough for someone to turn a loaded cart.',
    'I’ll count with the mic down. Give me a hand when the last wheel clears.',
  ]],
  ['the-sunday-rate', [nobby, jimmy], 'waterfront', 'nobby#a-fork-that-earned-its-rent', [
    'At the Mosh Pit we let anyone volunteer. Den ended up with every job nobody wanted.',
    'Give her the key and the Sunday rate. Write both down.',
    'I can promise the key. Help me work out the rate before I open the room.',
  ]],
  ['two-keys', [nobby, zarah], 'waterfront', berth('the-repair-bay-and-the-spare-key'), [
    'Burglar had both custodians try their keys while the shifts were there.',
    'Good. The lamp receipt named the closed service room. We fixed that in front of them too.',
    'Let’s show both of them where the damaged fitting is. They’re the ones opening up tomorrow.',
  ]],
  ['the-apron-estimate', [nobby, danny], 'waterfront', 'harbor-kaiju#after-the-fire', [
    'The reopening estimate uses what the apron could carry before the fire.',
    'They also filed the death as offshore. Can you mark where the office stood?',
    'I’ll mark the office and the peg that moved after breakfast. The bench stays uphill.',
  ]],
  ['letter-under-the-fixing', [eddie, nobby], 'waterfront', berth('the-ink-that-stayed'), [
    'The arrow board needs to come off when the route changes. The sign underneath stays.',
    'Give me a fixing I can undo with a cold hand.',
    'And keep it clear of that last letter. It’s all the old painter left us.',
  ]],
  ['bracket-provenance', [chada, nobby], 'waterfront', 'chada-boi#the-quiet-auction', [
    'Someone brought a hinge from a door that never existed. I nearly made him the evening’s act.',
    'What did the machinist call it?',
    'A refuse-truck bracket. I owe her a cut if I sell seats to hear the story.',
  ]],
  ['eleven-thursdays', [teddy, nobby], 'waterfront', 'nobby#the-thursday-noise', [
    'Eleven years of Thursday rehearsal and two gigs. Let me record the third.',
    'First find one Thursday all three of us will turn up.',
    'I’ll put the date on the notice. You can argue about the bass pedal after.',
  ]],
  ['the-signed-ticket', [jimmy, zarah], 'waterfront', berth('the-repair-bay-and-the-spare-key'), [
    'Whose name is on the spare lamp? The depot sent it for a room nobody can open.',
    'I corrected the room with both shifts there. The old entry’s still legible.',
    'Good. Leave me a copy the incoming shift can claim against.',
  ]],
  ['original-invoice', [jimmy, danny], 'waterfront', 'jimmy-rugpull#his-next-handover', [
    'You still have my first Berth invoice. The wages on it are paid.',
    'The invoice shows who waited for them and who’d promised the money.',
    'Keep it, then. I still want to read the fucking thing.',
  ]],
  ['morning-wage', [eddie, jimmy], 'waterfront', berth('the-ink-that-stayed'), [
    'The shutter owner offered Graff a morning’s wage to make the arrow permanent.',
    'And what happens when you need to move it?',
    'The owner paid for a removable board. I left a strip for the next shift to write on.',
  ]],
  ['washer-on-the-board', [jimmy, chada], 'waterfront', 'chada-boi#pocket-museum', [
    'You’ve spent fifteen minutes deciding if that washer is a pawn.',
    'You keep moving the bead and calling it an innocent man.',
    'It’ll be innocent in my pocket in about thirty seconds. Your move.',
  ]],
  ['the-second-till', [teddy, jimmy], 'waterfront', 'teddy-boi-jones#the-room-he-wants-to-fill', [
    'I’ve drawn a second till in the theatre plan, just for the backstage wages.',
    'Who’s allowed to count it when the first till comes up short?',
    'The stagehands. They’re the ones I want holding its keys.',
  ]],
  ['the-first-signature', [danny, zarah], 'waterfront', 'zarah8#a-plan-with-room-for-a-person', [
    'At the fish counter I asked who signed the first inspection.',
    'I said my name. Then I tried to hide in the form. I hated you for a week.',
    'Your second walk is a better answer than anything you could have said that day.',
  ]],
  ['read-back-the-arrow', [zarah, eddie], 'waterfront', berth('the-north-cut-burns'), [
    'I wrote the closure by hand and read it back before I rang the depot.',
    'I had enough light to paint a new arrow. People could still see the board at the turn.',
    'If it changes again, come and get me. Both directions have to agree.',
  ]],
  ['the-bell-clock', [chada, zarah], 'waterfront', 'chada-boi#two-bells-one-cold-night', [
    'The two warnings are the same interval apart on my tape. My recorder clock was wrong.',
    'The gauge repeated a reading as the power came back. That’s what I could verify.',
    'I’ll keep the sound and write down which clock it came from.',
  ]],
  ['the-second-announcement', [zarah, teddy], 'waterfront', 'teddy-boi-jones#the-night-the-lights-went-out', [
    'I didn’t know if the first closure announcement had got through.',
    'It got through to the people nearest the speaker. I left longer gaps on the repeat.',
    'Next time I’ll stand at the back. I’ll tell you how much of it carries.',
  ]],
  ['no-name-on-the-wall', [danny, eddie], 'waterfront', berth('a-hearing-beside-the-ice'), [
    'I’ve got the sums still owing. Some claimants asked to keep their names off the board.',
    'I can fit the sums. Will they be able to find their own entry?',
    'I’ll keep the matching slips behind the counter. Ask before you show one to anybody.',
  ]],
  ['two-envelopes', [chada, danny], 'waterfront', berth('the-black-tow'), [
    'On the launch recording: motor cuts, timber breaks, someone calls for a knife.',
    'And the bell from the flood?',
    'Different tape. Two bells and a power fault. Put the two in separate envelopes.',
  ]],
  ['the-empty-chair', [danny, teddy], 'waterfront', 'teddy-boi-jones#the-audience-for-an-empty-chair', [
    'You lit an empty chair after your singer asked you to leave her first song out.',
    'The room loved it. She still had to sit backstage and listen.',
    'If you’re calling her again, ask what she’d like the audience to know.',
  ]],
  ['a-drawer-of-marks', [eddie, chada], 'waterfront', 'the-first-witness', [
    'If I rub a mark off an old board, I keep a slip with where it came from.',
    'Do you keep the owner’s version if it disagrees with the slip?',
    'I keep both. A rubbing can’t tell me why the painter put it there.',
  ]],
  ['permission-to-keep', [eddie, teddy], 'waterfront', 'eddie-stax#whose-lettering-survives', [
    'Our first volunteer wanted the photo in the catalogue and the credit taken out.',
    'I’ll check whether the voice can stay. She might hear it differently played back.',
    'Ask her with the recording stopped. The sponsor can wait outside.',
  ]],
  ['room-for-a-question', [chada, teddy], 'waterfront', berth('the-ten-seconds-after-the-song'), [
    'I wanted you to play my two bells. Someone halfway down the line could have heard a new warning.',
    'The Boombox gave us a gap after the record. That’s when the apprentice asked about closing.',
    'Keep that gap. I’ll label my bells for a listening table instead.',
  ]],

  ['a-second-way-up', [joe, jack], 'lighthouse', 'nine-toes-joe#a-route-someone-else-can-take', [
    'This is the bend I meant for the shelter. Take the old route when you head back.',
    'If one guide waits here, the other one needs paying to stay on the upper turn.',
    'Write them both on whatever you take to the depot.',
  ]],
  ['the-heat-after-rain', [jack, nobby], 'yard', 'jack-the-bull#the-heat-he-kept-rerunning', [
    'Would you run another heat on that patch after rain?',
    'Give me a cart with the same load as the first lot had. We’ll see what happens to the wheels.',
    'All right. I’ll tell the crowd what we’re testing before they put money on anybody.',
  ]],
  ['counting-the-rice', [jack, jimmy], 'market', 'jack-the-bull#what-he-does-off-the-clock', [
    'I can cook rice for forty. Put that on the bill while we’re talking about costs.',
    'Are you paying the people doing the washing up?',
    'I asked for that one, didn’t I. Put forty bowls and two paid hands.',
  ]],
  ['the-unserved', [jack, zarah], 'landing', berth('the-trial-at-the-upper-landing'), [
    'I found room on the crossing sheet for the people who turned back.',
    'Did anyone ask one of them why?',
    'The last one had a load for two. I’ll put that down before I count her as served.',
  ], 'what-the-count-misses'],
  ['keep-the-hours', [jack, danny], 'market', berth('the-table-that-stayed-open'), [
    'I left the late hours on the notice. The sponsor wants a clean time to put on the flyer.',
    'The worker could only come back after closing. That’s why those hours exist.',
    'I’ll send him the whole sheet.',
  ], 'the-second-column'],
  ['credit-in-the-rain', [eddie, jack], 'wall', 'eddie-stax#five-credits-at-a-funeral', [
    'The man whose name’s biggest on a scaffold usually didn’t put the thing up.',
    'I know. I once had a board full of runners and no room for the people setting the course.',
    'Make the board bigger while it’s still dry.',
  ]],
  ['the-chipped-number', [chada, jack], 'landing', berth('an-island-with-a-shift-change'), [
    'The Ninth got its name from a chipped number nobody uses for allocations now.',
    'Good thing the name still gets people to the right door.',
    'I’d save the sound of the latch as well. You hear it before you can read the paint.',
  ]],
  ['three-warm-seats', [teddy, jack], 'market', 'teddy-boi-jones#the-room-he-wants-to-fill', [
    'My plan has three warm seats for whoever comes in late.',
    'People who stay to clear the track arrive after the first song.',
    'Then the seats stay empty till they get here.',
  ]],
  ['try-it-loaded', [nobby, joe], 'garden', berth('the-dark-turn-by-the-garden'), [
    'I had them set the trial boards out before the bend. See if your cart can stop there.',
    'It will if I get to the board before someone coming down the other way.',
    'Then leave a turnout wide enough for both of you. I’ll hold the tape.',
  ], 'the-wheel-width'],
  ['rain-rate', [jimmy, joe], 'crossing', 'nine-toes-joe#a-route-someone-else-can-take', [
    'I wrote down the return walk for both guides. Who signs for the extra time in rain?',
    'The other guide. They’ll be the first one who knows.',
    'Put both copies in something dry, then. I’ve seen your coat.',
  ], 'the-guide-wage'],
  ['behind-the-fence', [joe, zarah], 'lighthouse', 'zarah8#first-light-at-the-ninth-berth', [
    'Before we look at the display, take a look where the water left its mark.',
    'I see it. Stay here while I read from the shed. We’ll make two entries.',
    'I’ll wait. I want to see whether we’ve both been looking at the same tide.',
  ], 'gauge-and-boot'],
  ['the-office-is-land', [danny, joe], 'yard', 'harbor-kaiju#after-the-fire', [
    'The insurer says it was offshore. I’ve brought the map they submitted.',
    'Their circle includes the office and the water. Make them point to the office alone.',
    'I’ll ask them with the watch clerk sitting there.',
  ], 'three-at-the-stretcher'],
  ['leave-the-old-way-legible', [eddie, joe], 'wall', 'eddie-stax#the-paint-that-counted-feet', [
    'Two arrows pointed opposite ways on flood night. The rain stuck the old notice to the new one.',
    'Put the date where I can see it from this end of the lane.',
    'I’ll put the closure low. The next shift can lift the whole board out.',
  ]],
  ['the-drawn-eight', [joe, chada], 'island', 'nine-toes-joe#repairing-small-boats', [
    'If you find a clean eight in my deck, it’s probably the one I didn’t draw.',
    'Do you play with the deck face up?',
    'Only if you show me which washer on your chessboard is the bloody pawn.',
  ]],
  ['announcement-from-the-far-side', [joe, teddy], 'crossing', 'nine-toes-joe#the-way-above-the-water', [
    'Walk to the far end and read that again. I’ll listen from here.',
    'If you can only hear the last word, what should it be?',
    'Uphill. A person pushing a cart can do something with uphill.',
  ]],
  ['the-second-key-works', [zarah, nobby], 'yard', berth('the-repair-bay-and-the-spare-key'), [
    'Both copies turned. The apprentice still asked who she calls when a lamp arrives after closing.',
    'Put my number by the bench and the other custodian’s at the depot.',
    'I’ll write the hours beside both. She gets to know who’s actually on.',
  ], 'two-keys'],
  ['peg-after-breakfast', [danny, nobby], 'yard', 'harbor-kaiju#after-the-fire', [
    'Did the peg move again?',
    'It had shifted by breakfast. Anyone selling a reopening date can come and sit on it.',
    'Show me where it was the first time. I want both marks when we go back.',
  ], 'the-apron-estimate'],
  ['dead-pedal', [nobby, teddy], 'market', 'nobby#the-thursday-noise', [
    'The bass pedal’s back on the shelf. Its little light lies like a contractor.',
    'Bring the bass on its own. I can hear a string without the light.',
    'Fine. Give me three minutes to remember how the second song goes.',
  ]],
  ['one-wet-drawer', [danny, jimmy], 'market', berth('the-table-that-stayed-open'), [
    'One drawer came back. She brought me the handle from the one we’re still looking for.',
    'Keep that second one on the claims sheet when you write down the return.',
    'Two entries. She shouldn’t have to tell the story twice to get both.',
  ]],
  ['the-closed-lower-walk', [zarah, danny], 'landing', berth('what-the-berth-kept'), [
    'The lower walk stayed shut. The first money covered the watch and a radio.',
    'Someone will turn that into a story about how we settled every claim.',
    'Put the remaining balances beside the notice. I’ll make room.',
  ], 'the-first-signature'],
  ['cuttings-and-lenses', [zarah, eddie], 'garden', 'zarah8#the-glass-garden', [
    'Under a green lamp the mint looks sick. Take the lens away and it’s fine.',
    'That happens with the blue sign paint. Everyone asks for a new tin.',
    'I’ll bring both lenses next time. Come and look before you order anything.',
  ]],
  ['the-board-can-come-off', [eddie, teddy], 'wall', 'eddie-stax#whose-lettering-survives', [
    'The voice is out of the catalogue now. The photograph can stay.',
    'Did you hear that from her, or from the sponsor?',
    'From her, with the tape stopped. I asked whether she wanted a print.',
  ], 'permission-to-keep'],
  ['quiet-after-the-tape', [teddy, chada], 'market', berth('the-ten-seconds-after-the-song'), [
    'I’ve left the ten seconds after the last track empty again.',
    'On your programme it looks like a mistake.',
    'Good. Leave it blank on the running order. I’ll keep the mic down.',
  ], 'room-for-a-question'],
  ['a-fork-at-the-bench', [nobby, zarah], 'waterfront', 'first-witness-book-6-the-fork', [
    'The Book of the Fork gets read at the Mosh Pit. Then everyone argues about who keeps the old bench.',
    'I want to know where people go for water while you test the new one.',
    'Keep the old line in service. I only need one bay to try it.',
  ]],
  ['paint-and-the-wall', [eddie, danny], 'wall', 'first-witness-book-4-the-wall', [
    'People quote the Book of the Wall at me when they want their own mark kept forever.',
    'Can the next person still put up an account that disagrees?',
    'That’s why there’s an empty strip under mine.',
  ]],
  ['old-record-two-addresses', [chada, zarah], 'island', 'first-witness-triple-fork-chainfire', [
    'In the Triple Fork accounts, the same house can have two owners on two records.',
    'Then someone has to decide whose key they’ll let work at the door.',
    'I wish the record had left more room for the person already living there.',
  ]],
  ['difference-in-the-record', [danny, chada], 'waterfront', 'first-witness-master-chronology', [
    'Your label used Triple Fork for the old memory collapse as well.',
    'I’ve changed it. The chains split in 2880. The Datapocalypse was nine years later.',
    'Keep both dates visible. Somebody will give you a different account if you leave them one line.',
  ]],
  ['protection-in-plain-clothes', [joe, jack], 'waterfront', 'bitcoin-kid-army', [
    'People keep asking me if Alfie’s Army stands with the Bulls or with the Bears.',
    'They guard both. If anyone asks me to give his crew orders, I send them to GKniftyHEADS.',
    'Good. I’d rather walk home than stage another argument about who owns the watch.',
  ]],
  ['which-order', [jack, zarah], 'waterfront', 'hodl-x-warriors', [
    'Someone at the trials called every HODL Warrior one of the Queen’s people.',
    'The HODL X order serves the Queen. The crews who come together in the streets still have their own loyalties.',
    'I’ll ask the announcer to read the two names slowly before the next heat.',
  ]],
  ['the-name-and-the-person', [chada, danny], 'waterfront', 'null-the-prophet', [
    'What do you do if a record still gives you the right name and the person’s gone out of it?',
    'With the Antichain, I’d stop declaring a match from the name alone.',
    'I’d keep the voices somebody can recognise, too. Ask before you copy them.',
  ]],
  ['taking-water-uphill', [zarah, joe], 'island', 'first-witness-land-water-stewardship', [
    'The water keepers’ reading asks who does the work after the visitors go.',
    'Whoever lives uphill still has to carry it on a wet Wednesday.',
    'I’ll ask them which tank they can actually reach in the rain.',
  ]],
  ['the-broken-organ', [teddy, eddie], 'waterfront', 'eddie-stax#the-sound-of-a-good-room', [
    'You’ve been talking a while. Shall I play your organ solo?',
    'It’s a bass line. That organ had two keys that worked.',
    'I’ve got six notes on tape, Eddie. Four of them are you swearing.',
  ]],
  ['chips-in-the-tile', [danny, jimmy], 'market', 'danny-rankz#hobbies-that-refuse-to-sit-neatly', [
    'They always give the chipped domino to the next player. I think it’s my turn.',
    'Last time they wouldn’t let you keep score. What did you do?',
    'I rearranged the whole table while I was losing. They might’ve had a point.',
  ]],
  ['the-unpaid-advert', [chada, jack], 'garden', 'chada-boi#pocket-museum', [
    'I made two paper boats from the same unpaid advert. Mine’s the one with the shop name upside down.',
    'Winner gets to choose the next starting line. Wait till I nudge this leaf out.',
    'Leave it there. That’s the first corner. Someone should have told your cart that.',
  ]],
  ['mint-in-a-tray', [zarah, joe], 'garden', 'zarah8#the-glass-garden', [
    'Have you seen Ina? She’s got my last three seed trays.',
    'She gave me a mint cutting. I wondered why she’d put it in a broken lamp.',
    'Keep the mint. I’ll get the tray back myself before she plants a bloody tree in it.',
  ]],
  ['a-puppet-with-two-thumbs', [teddy, nobby], 'waterfront', 'teddy-boi-jones#the-part-he-plays-at-home', [
    'You left half a glove on the bench. I made it into a puppet.',
    'The other half’s in my pocket. Did you give it a name?',
    'No, but it keeps borrowing a spanner and forgetting where it put it.',
  ]],
  ['tomatoes-and-detectives', [danny, chada], 'island', 'danny-rankz#hobbies-that-refuse-to-sit-neatly', [
    'I named a hot pepper after a ship I missed. It’s the only one I can’t get to grow.',
    'Perhaps it had somewhere better to be.',
    'You can have the next one when it comes in. I don’t want a bloody theory about that too.',
  ]],
];
