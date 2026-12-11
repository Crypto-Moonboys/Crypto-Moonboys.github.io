// Frozen WAXP v1 routes from HODLKONG64/WAXP pull request #50. Each line holds one district.
export const columns = 9;

export const routes = [
  {
    id: 'last-train',
    startingPaint: 2,
    cells: `
      ####.#### rrttyyppg r##rtrgpy pptytypgg p##tAr##t ggtryptry gPP##t@#y ttgypprry tyrrytptg rp##g##tg rppyttryg ggtyyptrr
      ##ppA#P## rrttyygyr rpggpptyr yptgprrty #@tt#gy## ppptgyrrg rryygtppg ttyyppgpy ##trA##ry yrtgrygyr prtypgttp gggrptyyy
      ###tAP### ttggryppy trypggpyt ppyrtyrrg g##pyt@## rtyrrggyy yggtyprrr pttprgyyp ###tA#### yyrttgprp pptypyggt ###.E.###
    `,
  },
  {
    id: 'flooded-rails',
    startingPaint: 2,
    cells: `
      ####.#### ttyrpttry ppgrt#ryg ytyptrpgt r##PAt#gr #@tpr#ryy ppytgyytr ytPrpgrtt ##ttA##ry gprypttpp gytrrppyt rpygtyrty
      ##pyAPt## ryttgptyr grgyrttyp pptprgygg ##gyrr@## tyrprytpy pggttyytr ytrrgtypp ##trA#P## gyypprtyr rrgyprytg rttygpppy
      ###tApt## rggpytryp tppttggyr grrptyypp p#@trg### yrgpttygr tptggpyyy rPyrpgttr ##rrA#### gyppytppy ppytprrgg tgygrpttp
      ###yAP### rrytggpry yggprtppt ppggtyygt ##pttpg@# ygtpyrrtr rpgrytypp ttprgpyyg ##ytAr### ppyrgtytt rypptgryg ###.E.###
    `,
  },
  {
    id: 'night-shift',
    startingPaint: 1,
    cells: `
      ####.#### pgytrtggp tgrrpyrgt ggpytgypp ###tPry## #@gyrtp## ptrypggyt gpPyytrpr ###rA#### rgytpprgt gttprtygg yppggyrtp
      ##ptAP### tprygprgy pggrtggyr rypggytpg ###tyg@## gyytgprrr yypyrgtpg pptggyrty ###tAr### yptrtyprt rrgppgtyy gpttggryt
      ##ytAP### yggrppprg gprygttyp ryyptytgg ##@tgpt## pggtrtygp ttprgpyyr grPptyggp ###tA#### rrtggpryp pptggytyg gtrpyggrp
      ###tAP### rtprrggtp pprtggtyr tygrgptyp ###pgtr@# ggyrtygpt yrggttypp tpgpgrryg ###rAt### pyygrrptg gprrtpggy ppgtygrrt
      ##ttAP### rtggyygrp ppytgrggt gytrpggyr #@ggptt## yrpttggyp ggpyrpttt rtggytpyr ##rtAr### ytggrptgg gppyytyrp ###.E.###
    `,
  },
  {
    id: 'service-shaft',
    startingPaint: 2,
    cells: `
      ####.#### pggtyrrgt rrpgtgtyp gtpyyrggr ####ty### #@Prrtyp# ####g#### tppyrygpp ygggttygr pytggrrty ttpyryygg gryttpgrp
      ##ttAp### yggrtyrrg pptgygtyp y##yt###r #tpptr@## ####p#### tgyrpgppt ggrrytppy pttrggyrg rpggtpptt yyrgtgtpp gptprgyry
      ##tPPt### rrtgygryg yppggpttp gytrpgpgy rgytgyrpp ####r#t## ##@ypgpt# ####r#### ttppyrggt pgtrgrryg ypgggtptt ryyppgtgg
      ##pryy### ttgprgypt ppyyttgrg ggrrgyypt ###pg#### #trptrP@# ####y#### ygpytrrgg pprggrtyp rgtyptpgt ggytrgtyy rtpgprpgg
      ##yrAP### ygtgrtppt rrpptyggg gpygprtyr gprrptggt ytggtyprr ####g#### #@ptrpyr# ####t#### ppgyrtgpp tgpryygty gttggpryp
      ###tP#### ryggtyppg gptyrgtty yrrpgpggr ##y#r#### #ptgrt@## ####g#### tgpprgtty rrgtpygpp yggrtppgt pppgtygyg gtgyrprtp
      ###pAt### gryptgyyg yypgygrrp ####y#g## ##@Ppgrt# ####p#### rggptprgt rtyggyrpt ppgrtggyp ytgyrprgg gpygttryp ###.E.###
    `,
  },
  {
    id: 'bedrock-line',
    startingPaint: 1,
    cells: `
      ####.#### gtprggyrg yggtrppgt pptggyrgr ###yp#### #rgttrP@# ####g#### gyrggtprg ptgygrgyp ggprtygpg tygprgtgg rrtggypgr
      ##tyrg### ygpgggryt pgrtgrggp ttggpprgg grgytygpg ####y#y## #@Pgrgtt# ####t#### ppgtggryt ggyrtrgpg rygpgtypp tpggrpggr
      ###tA#### pggtgygtr ttggyppgg ###gg#### #trtgp@## ####r#### yprggtytg tggrrgtpy ggypgrgrg rptgrgtyt tgygprpgg ggtgryppr
      ##ppP#### rgptgtygg ygggrppgt pptrggyrg ####t#### ##@Pgryp# ####g#### ttggrggpy ggprygtrp tyrgggtgy pggtrygtt gyrgpprgg
      ##trA#### gyrpgtpgg tggtygrpg rrgggypgt ggrygrgyp ptgrgprtg ###rp#### #tggypP@# ####t#### gpgtyrggt yttgggppr ggyrgpgry
      ##ryP#### ggrytgptg tpggyrggr ####t#### #@trptgg# ####y#### gyggrptty pggtyrggp gggrgtytp trgpgpggr ytpggyrgg gprgtggrp
      ###rAt### rpggtyrgg ytgygppgt ggrtggtpy yttggrgpg ###yp##t# #ggypP@## ####p#### pgrgyggrt gtgprgtgy rggypgtgg gprrgtgpp
      ##ttP#### gtyggrrpg rpgygtggt gggrppygt ####t#### ##@Pgrtt# ####g#### tggtrygpp ypgtgtrgg ggpryggpt tygrgptgg rpggryygt
      ###tAP### ggyrggyrt tpggrggpr pgtygtpgg ggryggtpp ppgtrggty ###gy#### #trgtgP@# ####g#### gyggpgrgg rpgtygprg ###.E.###
    `,
  },
  {
    id: 'freight-depths',
    startingPaint: 2,
    cells: `
      ####.#### ####y#### ##ygp#### ##t###### ##t###### @Pg###### ##r###### yygrgpyry prgptrpgp ggrggprry tgpyrpgyy rgtygptpr
      yryrrygpg gpgyryggy pygrrtpgr ##y###### ##ttP@### ##g###### gyrgpygtg ##y###### ##yrtg### #####g### gpprgrgtp grgrgyygr
      #####A### rtryrtggg #####p### #####gp## ######t## ######t## ######gP@ ######p## pgtprgytr tgpttrrrg rtyggggty ptgpggtgg
      rypytryrg rggrrgtgp gtgtryggp ######p## ##@Pygt## ######t## ######y## ###grry## ###r##### ptyPpryrp gtgrryyyt gtrgpgtrt
      ###A##### rgygryggp ###y##### ##tt##### ##r###### gptprtrrr ##p###### ##tP@#### ##g###### gyggtyytr typptrpgg prtgpgpyr
      trrgprygr ##t###### ##ytry### #####g### ytypypygr #####p### #####rP@# #####r### ygyyytytg tgrpyyyrt rggrppyry yggytgytp
      #####A### rtrptyggt yrggyggpr gtgrrprgp #####r### ###@Pg### #####p### #####t### #####yy## ######y## ytrggpgyy ypttgypgr
      rpgpggytg ######t## ###rrgr## ###t##### gpttrttpt ###y##### @Ppg##### ###t##### gtgrggppp ypryrrrgt prggrrrpr ryprgtrpp
      ###A##### tgppgrggg ggtprgrpp ###p##### ###ggP@## ###p##### pgygyyrgr ###y##### ##gy##### ##r###### yypygpytg trtrgtppr
      tytgyptpt ggptgtpyy ##p###### ##pgypg## ######g## ggtrgtygr ######r## ####@Pg## ######y## gggyggPtg gpgygtgrp ytrttpgrg
      ######A## gppgytrrr gyrgygypr ypytgtrpg ######y## ######gP@ ######y## ######y## ####ygg## ####p#### ytrgrpttr ###.E.###
    `,
  },
  {
    id: 'ghost-terminus',
    startingPaint: 1,
    cells: `
      ####.#### yttrtgpgt ####r#### ####gyr## ######p## rtrprgrpg ######r## ######gP@ ######p## ppttggrrp ytrrgrgpg yyyppggpg
      ggpgyyryp ygrygttry gyrgpgrrr ######t## ###@Ppp## ######r## rtggtgygp ######r## ##ppggg## ##g###### ggprggggt prgprrgpg
      ##A###### ##y###### ##ptgg### #####g### yytggtggg pgrggpprp #####p### #####gP@# #####g### gyggrrprp ygryptpgg yppgggygt
      tgypgrtgy gggyyyytt rggtgyygp ypgtrrttg #####t### #####pyP@ #####g### #####r### ###ggr### ###r##### ygggggggr pgtrtgprg
      ###A##### gggtgygpp ###r##### ###ygtg## ######p## rprrgrrrt ######y## ####@Pg## ######r## gggggggyg ygygrtggt prrprrgrt
      yryrgppyp gygpgrgtp pgrggyggp ######r## ######rP@ ######y## ######p## ##ptggr## ##r###### ytPgpypgr ggyytgyrr tryrrtrgp
      ##A###### ##r###### ##tytyt## ######g## pryytptgg ytgyrgypp tggprpgyp ######p## ######gP@ ######r## gygptggpt pyggggpgr
      pptyptrgr rtgrggryt ygygggrgy ######r## ###@Ptg## ######g## gprggptgt ######r## ###tgtp## ###t##### gggypyprr ryprgytgy
      ###A##### ###y##### ##gg##### ##r###### ygyyppgrg ggyggyypg ##r###### @Py###### ##t###### ggprgpggp pgtprgpgp ppgtpggtg
      ptygggptr ggtrgtpyr ptgtpyrgy ##y###### ##gP@#### ##g###### ##t###### ##yyrrp## ######r## rtggggptg gryrygggg gtrrtggry
      ######A## rggggtygt ######t## ###ggtt## ###p##### gggrrygpr ###y##### ###gP@### ###y##### rptpgyptp rypgtytpt gyyggttgt
      tgypgggpg rrprgtggp tgtttppyy gttygrpry ###r##### @Pyg##### ###r##### ###y##### ###pggg## ######t## grgyrtPtr ygppgrrgt
      ######t## ptgrptrtg rrtytgttp ######y## ######yP@ ######g## yggggtgtp ######r## ####gtp## ####r#### tygrppgyt ###.E.###
    `,
  },
  {
    id: 'wtf-hard',
    startingPaint: 1,
    cells: `
      ####.#### ggrrgypgr ####t#### ####tryg# #######g# rgrgrgggg #######t# ##@Pytgg# #######r# pgtrggppt gpptrggtp ygggggygr
      ggyrgggtp pgrtttrgg tgggtytrg #######r# ###@Pygg# #######g# pgpgrgrtp #######y# ##gtgggr# ##g###### tgtgyyggy tpgrrrggg
      gyrttgrgr gpgrgtggp ##t###### Agpgttg## ######t## pgygtytgg yypggtrgg ######t## ######yP@ ######g## yggrgggtg gytyytppy
      ygpgytyyr rpgrgprtg pgygytttg ######r## ##@Pygg## ######p## ######t## #prppgp## #p####### yygpyrgry ggrpygtpr gpggygrrg
      #A####### #y####### #yytgg### #####r### tgtggyytr rgrtygggy #####t### #####gtP@ #####t### gryggpygt tgrrggggg gygryggrg
      #####A### ttgttprgg gyggggggg #####y### @Ppgtg### #####p### gtggytyrg #####r### #####ggg# #######y# gygggrryg tgrggtpty
      trgrryrtt gggrprgty #######t# ###ytgggA ###r##### ypypgprgg pttpggyrg ###t##### @Ppt##### ###p##### yggggpygg rpggggggt
      ptptgggpg ggrgtpggg gprppgyyg gyptggtgt ###p##### @Pgg##### ###g##### ###y##### ###prgr## ######y## grrgrtygr ptrtyrtgt
      ######A## ######p## ##pgrtp## ##y###### ggtgtgppg gggtprggt gpprrytgy ##p###### ##gpP@### ##y###### prrrggggy pypypgypg
      ##A###### trgggygyg ygrggpggg ##t###### @Pg###### ##g###### ##t###### ##gygggp# #######g# tgggrgytr tyttypptr tprppgrtp
      grrggrtpp rgggggggr #######y# ###grgryA ###p##### gygggtgtr ###p##### ###rrgP@# ###g##### pptprrtgg yrygppygt rpggygggg
      gpyptytpg ytptpgttg yyggtgtrr ###p##### ###gtpP@# ###r##### gygryygyy ###p##### #ggg##### #g####### ggrgtgtgy prrgggtgg
      #A####### #p####### #gtgtgg## ######g## ypggpggrp gtyytpyrg ######y## ######yP@ ######g## ygyypptpy gtygggrtp pggpprpgr
      ######A## gtgpggtgy trttggrrr ######r## ##@Pgry## ######g## rrgpgyyrg ######t## ##pggyg## ##g###### rpprttggr ggpgtgtyr
      rgpggrrgy ygygptgyp ##y###### Atygrrgt# #######t# ppgpgrtgr #######y# ####@Pgy# #######p# rggytryyg ggpypygpy gggyyrggp
      ggyggggpr yygtggypt gprppgygg #######t# #####@Pg# #######g# yrrgggprr #######r# ###gggrg# ###p##### grryrtryt pggggygrg
      ###A##### rgrgytrpg ###r##### ###rgrr## ######g## ggytpgggg yrpgygppy ######p## ######pP@ ######r## ggyrgyyyg trgrtttgg
      gtyggggtt ######p## #@Pgggg## ######g## ######g## ####ggp## ###.E.###
    `,
  },
].map(({ id, startingPaint, cells }) => {
  const track = cells.trim().split(/\s+/);
  const crownRows = track.flatMap((row, index) => row.includes('@') ? [index] : []);
  return { id, startingPaint, track, crownRows };
});
