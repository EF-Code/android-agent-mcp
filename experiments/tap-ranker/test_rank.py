import json
import subprocess
import unittest
from pathlib import Path

import numpy as np

from extract import features, fields, i32
from train import partition, unpack

class TestRanker(unittest.TestCase):
    def test_signed_rect(self):
        self.assertEqual(i32((1 << 64)-1), -1)
        self.assertEqual(fields(b"\x08\x00\x12\x03abc")[2], [b"abc"])

    def test_feature_range_and_lexical(self):
        x=features("Tap Save changes",("p",(0,0,20,30),"Button","Save","Store","save_button",[0]*6,2),100,100,"click")
        self.assertAlmostEqual(x[0], 1)
        self.assertEqual(x[-6], 1)
        self.assertTrue(all(0<=v<=1 for v in x))

    def test_app_split_ignores_episode_and_target(self):
        self.assertEqual(partition({"app_group":"x","episode":1,"target":5}),
                         partition({"app_group":"x","episode":6,"target":0}))

    def test_invalid_checkpoint(self):
        with self.assertRaises(ValueError):
            unpack(b"TPR1"+b"\x00"*40)

    def test_python_node_parity(self):
        model=Path("results/tap-ranker.tpr")
        score=unpack(model.read_bytes())
        rng=np.random.default_rng(9)
        x=rng.random((32,37)).tolist()
        p=subprocess.run(["node","--input-type=module","-e",
          "import {loadRanker} from './rank.mjs'; import {readFileSync} from 'node:fs'; "
          "console.log(JSON.stringify(loadRanker(readFileSync(process.argv[1]))(JSON.parse(readFileSync(0,'utf8')))));",
          str(model)],input=json.dumps(x),text=True,capture_output=True,check=True)
        np.testing.assert_allclose(score(x),json.loads(p.stdout),rtol=1e-5,atol=1e-5)

if __name__=="__main__":
    unittest.main()
