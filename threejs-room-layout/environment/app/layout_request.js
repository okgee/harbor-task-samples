// Layout request data (read-only; do not modify this file).
window.__LAYOUT_REQUEST = {
  "room": {
    "width": 10,
    "depth": 10,
    "height": 3
  },
  "fixed": [
    {
      "id": "pillar",
      "size": {
        "w": 0.6,
        "h": 3.0,
        "d": 0.6
      },
      "position": {
        "x": -2.0,
        "z": -2.0
      }
    },
    {
      "id": "radiator",
      "size": {
        "w": 1.8,
        "h": 0.8,
        "d": 0.3
      },
      "position": {
        "x": 3.0,
        "z": -4.85
      }
    },
    {
      "id": "door",
      "size": {
        "w": 1.0,
        "h": 2.1,
        "d": 0.2
      },
      "position": {
        "x": 4.9,
        "z": 1.0
      }
    }
  ],
  "instructions": [
    {
      "id": "i1",
      "object": "desk",
      "size": {
        "w": 1.6,
        "h": 0.75,
        "d": 0.8
      },
      "against": "north",
      "offset": 0.4,
      "face": "south",
      "x": -1.0
    },
    {
      "id": "i2",
      "object": "chair",
      "size": {
        "w": 0.6,
        "h": 0.9,
        "d": 0.6
      },
      "near": "desk",
      "distance": 0.5,
      "face": "north"
    },
    {
      "id": "i3",
      "object": "shelf",
      "size": {
        "w": 2.4,
        "h": 2.0,
        "d": 0.4
      },
      "against": "west",
      "offset": 0.2,
      "face": "east",
      "z": -2.0
    },
    {
      "id": "i4",
      "object": "plant",
      "size": {
        "w": 0.5,
        "h": 1.2,
        "d": 0.5
      },
      "against": "north",
      "offset": 0.0,
      "face": "south",
      "x": 3.0
    },
    {
      "id": "i5",
      "object": "sofa",
      "size": {
        "w": 2.2,
        "h": 0.8,
        "d": 0.9
      },
      "against": "south",
      "offset": 0.3,
      "face": "north",
      "x": -2.0
    }
  ]
};
