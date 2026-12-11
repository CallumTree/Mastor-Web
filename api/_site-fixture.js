/**
 * The cost test's site-capture fixture: a council kitchen and bathroom job's scope lines and 8 spoken captures, each with the
 * answers a good read gives. No real names or addresses. (Files starting with "_" in /api are not routes on Vercel.)
 */
export default {
  "scope": [
    {
      "key": "L1",
      "text": "Strip out existing kitchen units — No. 3"
    },
    {
      "key": "L2",
      "text": "Supply and fit 2.4m kitchen worktop — No. 3"
    },
    {
      "key": "L3",
      "text": "Replace bath panel — No. 5"
    },
    {
      "key": "L4",
      "text": "Renew WC and cistern — No. 5"
    },
    {
      "key": "L5",
      "text": "Electrical first fix kitchen — No. 3"
    },
    {
      "key": "L6",
      "text": "Plaster skim bathroom walls — No. 5"
    },
    {
      "key": "L7",
      "text": "Fit extractor fan bathroom — No. 5"
    },
    {
      "key": "L8",
      "text": "Install new radiator kitchen — No. 3"
    },
    {
      "key": "L9",
      "text": "Lay vinyl flooring kitchen — No. 3"
    },
    {
      "key": "L10",
      "text": "Tile splashback — No. 3"
    },
    {
      "key": "L11",
      "text": "Supply and fit internal door — No. 5"
    },
    {
      "key": "L12",
      "text": "Decorate bathroom — No. 5"
    },
    {
      "key": "L13",
      "text": "Supply and fit internal door — No. 3"
    }
  ],
  "captures": [
    {
      "key": "M1",
      "transcript": "Right, number 3 kitchen, all the old units are out and gone in the skip, so that's the strip out finished.",
      "expected": {
        "complete": [
          "L1"
        ],
        "vo": 0,
        "mustNotComplete": []
      }
    },
    {
      "key": "M2",
      "transcript": "Number 5 bathroom, the WC and cistern are renewed, tested it and no leaks, that's done.",
      "expected": {
        "complete": [
          "L4"
        ],
        "vo": 0,
        "mustNotComplete": []
      }
    },
    {
      "key": "M3",
      "transcript": "Number 5 bathroom, we've lifted the floor and the joists under the bath are rotten. Three of them need cutting out and replacing, about two metres each. That's not in the schedule, so the client needs telling.",
      "expected": {
        "complete": [],
        "vo": 1,
        "mustNotComplete": []
      }
    },
    {
      "key": "M4",
      "transcript": "Number 3 kitchen, the worktop's about half done. Got the first run in, still got the return to do tomorrow.",
      "expected": {
        "complete": [],
        "vo": 0,
        "mustNotComplete": [
          "L2"
        ]
      }
    },
    {
      "key": "M5",
      "transcript": "Plastering the bathroom walls at number 5, the skim should be done tomorrow if it's dry enough.",
      "expected": {
        "complete": [],
        "vo": 0,
        "mustNotComplete": [
          "L6"
        ]
      }
    },
    {
      "key": "M6",
      "transcript": "Hung the internal doors in the two houses today, all done and the handles are on.",
      "expected": {
        "complete": [],
        "vo": 0,
        "mustNotComplete": [
          "L11",
          "L13"
        ]
      }
    },
    {
      "key": "M7",
      "transcript": "No access at number 3 this morning, tenant wasn't in. Lost about three hours, we're back in tomorrow.",
      "expected": {
        "complete": [],
        "vo": 0,
        "mustNotComplete": []
      }
    },
    {
      "key": "M8",
      "transcript": "Number 5 bathroom, the bath panel's replaced and finished. While we were in there the wall behind the toilet has blown, it's damp, needs hacking off and re-boarding, about four square metres. That's extra.",
      "expected": {
        "complete": [
          "L3"
        ],
        "vo": 1,
        "mustNotComplete": []
      }
    }
  ]
}
