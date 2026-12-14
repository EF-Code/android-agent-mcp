import json
import struct
import subprocess
import unittest
from pathlib import Path

import numpy as np
from semantic import extras

def candidate(label):
    return ("",(0,0,1,1),"Button",label,"","",[0]*6,0)

class SemanticTests(unittest.TestCase):
    def test_compose_matches_new_note_not_delete(self):
        self.assertEqual(extras("Compose a memo",candidate("New note"))[:2],[1,1])
        self.assertEqual(extras("Compose a memo",candidate("Delete"))[:2],[0,0])

    def test_empty_label(self):
        self.assertEqual(extras("Compose a memo",candidate("")),[0]*9)

    def test_checkpoint_runtime_parity(self):
        path=Path("results/semantic-linear-int8.tpl")
        blob=path.read_bytes()
        magic,d,s,b=struct.unpack_from("<4sBff",blob)
        self.assertEqual((magic,d,len(blob)),(b"TPL1",46,59))
        x=np.random.default_rng(1).random((32,46)).astype(np.float32)
        scores=x@(np.frombuffer(blob,np.int8,d,13).astype(np.float32)*s)+b
        node=subprocess.run(["node","--input-type=module","-e",
            "import {loadLinear} from './semantic-linear.mjs'; import {readFileSync} from 'node:fs'; "
            "console.log(JSON.stringify(loadLinear(readFileSync(process.argv[1]))(JSON.parse(readFileSync(0,'utf8')))));",
            str(path)],input=json.dumps(x.tolist()),text=True,capture_output=True,check=True)
        np.testing.assert_allclose(scores,json.loads(node.stdout),atol=1e-5,rtol=1e-5)
