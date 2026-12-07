# Fly room

Fly room is a personal module: fly stocks, a cross planner and crosses tracked from set-up to
collecting. It lives in `src/personal/flyroom` and, like Label Studio in `src/personal/labels`,
is built in only on a computer whose `.env.local` sets `VITE_PERSONAL=1`. Builds anywhere else
leave both out entirely. Switch it on in Settings > Modules.

## Stocks

Each stock is a small file, such as `Fly room/Stocks/w1118.flystock.yaml`. Fly stocks made by
the Inventory module are the same kind and show here too. A stock has its genotype, source and
stock number, where it is kept, its status (Healthy, Quarantine, Weak or Dead), when it was
established, alleles that kill in two copies, what its transgenes show (such as `w+mC`), and how
often it is flipped.

A stock record is meant to be the only place a fact about that line lives, so it also holds:

| Field                     | What it is for                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| What it is for            | Driver, reporter, effector, mutant, control or balancer. The fly lines page is grouped by it.       |
| Transgenes show           | What a transgene shows, such as `w+mC`. Left empty, the scheme designer treats it as invisible.     |
| Pathway                   | The pathways the line reports on or acts in, such as Imd.                                           |
| Induction                 | What switches it on, such as `RU486 200 µg/mL, 24 h` or `29 °C`.                                    |
| Readout                   | What is seen when it is on, such as `Systemic GFP`.                                                 |
| Also known as             | Other names it goes by, such as `ElavGS`, so a note or a plan naming it still finds it.             |
| Vials                     | How many vials are being kept.                                                                      |
| Quarantine until          | When a quarantine ends, so it does not sit on the record for ever.                                  |
| Checked against the vials | When the record was last confirmed against what is on the shelf.                                    |
| Taken on trust            | What is assumed rather than checked, such as a chromosome. Shown marked wherever the stock is used. |

These were the facts that used to be written in the notes, on the vial label, or in a
hand-written index page, where nothing could read them and nothing could check them.

Genotypes are written chromosome by chromosome, `X ; 2 ; 3 ; 4`, with a slash between a
chromosome's two copies: `w ; Sco/CyO ; TM3/TM6 ; +`. One entry means both copies are the same.

An open stock shows what it carries on each chromosome, its balancers and the markers to see.
Each allele or transgene opens a FlyBase search. A FlyBase ID (FBst, FBal, FBti and so on)
opens its FlyBase page, and a Bloomington number opens that stock's FlyBase page (FlyBase names
Bloomington stocks FBst plus the number in seven digits). The status can be changed straight
from the list. Tags, such as projects, filter the list; a stock can have several.

Above the tabs, genotypes can be drawn with the copies one over the other or on one line, and
coloured by chromosome with balancers marked. The planner shows progeny as a table, as cards
under the cross, or chromosome by chromosome.

Import CSV adds stocks from a spreadsheet, such as the Drosophila Lab Manager's Export CSV. It
finds the columns by their headings (name, genotype or X/2/3/4 columns with their balancer
columns as second copies, source, Bloomington number, date added, status, notes). Rows where a
name or genotype with a comma was not quoted are mended. Every row becomes a stock, repeats
included; a stock already here with the same name and genotype is skipped, so importing a file
again adds nothing.

## The fly lines page

Build the fly lines page writes `Fly room/Fly lines.md` from the stock records: a table for
each role, with the genotype, the chromosomes it carries something on, the pathway, induction
and readout where those are filled in, the vials and where they are kept. Lines recorded as
lost are listed under Lost rather than quietly dropped.

The page is written only between its two markers, so anything written below them is kept. A
page with no markers was written by hand and is never replaced: it is left as it is and the
check reports where it and the records disagree.

## Check records

Check records runs when the button is pressed, never on its own, and changes nothing unless a
button on a finding is pressed. It reads the stocks, the crosses, the line plans and any page
whose title speaks of lines or stocks, and reports:

- **Wrong or contradictory.** One line entered twice under two names, by stock number, FlyBase
  ID or genotype. A line a page or a plan names with no stock record. A page and a record that
  disagree about pathway, induction, readout or what the line is for. A stock recorded as lost
  that a plan or a cross still waits on. A stock number no centre could have issued, or a
  FlyBase ID that is not that stock.
- **Worth checking.** A fact the notes say was assumed or needs verifying. A leftover an import
  put in the notes. A quarantine with no end, or one that has passed. A flip more than two
  intervals overdue, which sends you to the vial label rather than claiming to know better than
  it. A record nobody has checked against the vials for six months.
- **Missing.** A marker, induction or pathway that only the notes hold. A transgene with
  nothing recorded for what it shows. No role, no label, no location, no vial count, no flip
  interval: the facts somebody else would need to keep the stocks alive.

Each finding names every file the fact lives in and opens any of them. A fix button appears
only for the mechanical things, a flip date or marking a record checked. Genotypes, pathways
and plans are reported and never changed, because only you know which of two places is right.

## Cross planner

Choose the virgin females and the males, from stocks or typed in. The planner lists every kind
of progeny by sex, with its share, the markers to sort it by ("Cy, Sb; not Hu, Sco"), and
marks those free of balancers. Flies with two copies of a balancer, of a lethal marker, of an
`l(…)` allele or of an allele the stock lists as lethal are left out, and the rest share 100%.
A note warns when the mother's chromosomes could recombine. Recombination itself is not
modelled.

From any kind of progeny: track a cross for it, cross it on (it becomes a parent in the
planner), or save it as a new stock.

## Design a scheme

Design a scheme works out how to get from the stocks in the collection to a line, generation by
generation. There are two ways in.

**Two lines.** Choose two stocks and it says whether what they carry can assort freely or has to
be recombined onto one chromosome, which chromosome each line puts something on, and which of
the two has to supply the virgins. An allele on the X reaches sons only through their mother, so
the cross has to go responder virgins by driver males; the other way round no son carries it.

**A target genotype.** Type the genotype wanted, X ; 2 ; 3 ; 4, and it searches the collection
for routes to it, shortest first. A stock only takes part if it carries something wanted, a
balancer or a dominant marker. If no stock carries a needed allele, it says which to order
rather than inventing a route.

Either way each step comes back with the cross, the flies to keep, and the markers to score:
what to keep, what to discard, and whether virgins, males or both are wanted. Every cross is
worked out with the same engine as the Cross planner, so the two can never disagree.

A step is marked **By sight** when the markers alone pick the right flies out. Where they
cannot, the step is marked with what can settle it instead:

- a **progeny test** when both classes carry the same allele and only the dose differs, which
  single pairs settle;
- **PCR** when an allele carries no marker that can be seen at that step, naming the allele and
  the sibling class it cannot be told from.

Alleles with no visible marker are followed through the balancer on the other copy for as long
as that works. A transgene's own marker is only used where a stock says what it shows (Transgenes
show, such as `w+mC`): two lines marked the same cannot be told apart by that marker, and the
scheme says so rather than leaving it to be assumed.

Two alleles wanted on one copy of a chromosome cannot assort, so the scheme adds a recombination
screen instead of a cross: make a female carrying one on each copy, balance her recombinant
chromosomes, and establish single lines. The screen is blind when neither insertion shows a
marker, so each line is confirmed by PCR. The recombination rate can be set; from it the scheme
gives the lines to screen for a 95% chance of one recombinant, which is 29 lines at 10% and 299
at 1%.

Routes are offered with the one that can be scored by sight first, since a blind screen costs
single pairs, PCR and the vials that come back empty. Each route shows its generations and how
many steps cannot be scored by sight, so a shorter route with a screen can be weighed against a
longer one without.

**Save as a line plan** writes the scheme into Transgenic lines as a plan with one step per
generation, the flies to collect, and the selection key and any PCR in each step's reason. From
there it is tracked, scheduled and exported like any other plan. Morgan can design a scheme
too, and **Explain the genetics** on a line plan explains one step by step.

Recombination itself is not modelled, and the 4th chromosome does not recombine.

## Crosses

A cross is a file such as `Fly room/Crosses/w × CyO.flycross.yaml`. From its set-up date and
temperature it gets a timetable: when to move the parents on, when the first progeny hatch,
the window for collecting virgins, and the last day before the next generation hatches. The
usual timings:

| Temperature | Move parents | First hatch | Last day | Collect virgins every |
| ----------- | ------------ | ----------- | -------- | --------------------- |
| 18 °C       | day 6        | day 19      | day 36   | 16 hours              |
| 25 °C       | day 3        | day 10      | day 18   | 8 hours               |
| 29 °C       | day 3        | day 8       | day 15   | 6 hours               |

Ticking steps off moves the cross on to Collecting and then Done. Steps due show on the Home
card Fly room today, with stocks due a flip, and on the calendar. A cross crossed on from
another keeps a link to it, so a scheme can be followed back to its first parents.

Print a label opens Label Studio, where stocks and crosses can fill a label.
