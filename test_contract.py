"""Local harness. No network or transaction claims."""
import json
import sys
import unittest
from types import SimpleNamespace as NS, ModuleType

sdk = ModuleType("genlayer")
sdk.u32 = int
sdk.Address = str
sdk.TreeMap = dict


class Return:
    def __init__(self, value):
        self.calldata = value


def consensus(propose, validate):
    value = propose()
    if not validate(Return(value)):
        raise ValueError("DISAGREE")
    return value


sdk.gl = gl = NS(Contract=object, public=NS(write=lambda f:f, view=lambda f:f),
                 message=NS(sender_address="owner"),
                 nondet=NS(web=NS()), vm=NS(UserError=ValueError, Return=Return,
                                             run_nondet_unsafe=consensus))
sys.modules["genlayer"] = sdk
import contract as c


class Drafts(unittest.TestCase):
    def setUp(self):
        self.book = c.Pickspan()
        gl.message.sender_address = "owner"
        self.text = "Raise one and three\nLift two and four"
        gl.nondet.exec_prompt = lambda _: "1010 0101"

    def test_all_binary_lines(self):
        from itertools import product
        for size in range(2, 9):
            for bits in product("01", repeat=size):
                line = "".join(bits)
                runs = c.spans(line)
                if len(set(line)) == 1:
                    self.assertEqual(runs, [(0, 0)])
                    continue
                covered = []
                for start, length in runs:
                    chunk = (line * 2)[start:start + length]
                    self.assertEqual(len(set(chunk)), 1)
                    self.assertNotEqual(line[start - 1], chunk[0])
                    self.assertNotEqual(line[(start+length) % size], chunk[0])
                    covered.extend((start+i) % size for i in range(length))
                self.assertEqual(sorted(covered), list(range(size)))

    def test_hidden_seam(self):
        plan = ["1010", "0101", "1010"]
        faults = c.audit(plan, 1)
        self.assertEqual(len(faults), 4)
        self.assertTrue(all(f["wraps"] and f["axis"] == "end" and
                            f["length"] == 2 for f in faults))
        self.assertEqual(c.audit(plan, 2), [])
        self.assertTrue(any(f["length"] == 0 for f in c.audit(["1000", "1100"], 4)))

    def test_consent(self):
        b = self.book
        b.inspect_draft(1, "mill", 1, self.text)
        self.assertFalse(b.production_plan("owner/1"))
        with self.assertRaisesRegex(ValueError, "EXISTS"):
            b.inspect_draft(1, "mill", 2, self.text)
        with self.assertRaisesRegex(ValueError, "MILL_ONLY"):
            b.release("owner/1", "1010 0101")
        gl.message.sender_address = "mill"
        with self.assertRaisesRegex(ValueError, "PLAN_CHANGED"):
            b.release("owner/1", "0101 1010")
        b.release("owner/1", "1010 0101")
        self.assertEqual(b.production_plan("owner/1"), "1010 0101")
        with self.assertRaisesRegex(ValueError, "NOT_READY"):
            b.release("owner/1", "1010 0101")

    def test_untrusted(self):
        for pair, error in [(["1000 1111","1100 1111"], "DISAGREE"),
                            (["1010"]*2, "UNCLEAR"), (["XXXX 1010"]*2,"UNCLEAR")]:
            gl.nondet.exec_prompt = lambda _: pair.pop()
            with self.assertRaisesRegex(ValueError, error):
                self.book.inspect_draft(1, "mill", 2, self.text)
        with self.assertRaisesRegex(ValueError, "ROWS"):
            self.book.inspect_draft(1, "mill", 1, "")
        self.assertFalse(self.book.inspect_record("owner/1"))

    def test_prompt_outage_and_owner_isolation(self):
        def unavailable(_):
            raise RuntimeError("model unavailable")
        gl.nondet.exec_prompt = unavailable
        with self.assertRaises(RuntimeError):
            self.book.inspect_draft(9, "mill", 1, self.text)
        self.assertFalse(self.book.inspect_record("owner/9"))
        for sender, answer in [("owner", "1010 0101"), ("other", "1111 0000")]:
            gl.message.sender_address = sender
            gl.nondet.exec_prompt = lambda _: answer
            self.book.inspect_draft(9, "mill", 1, self.text)
        self.assertEqual(json.loads(self.book.inspect_record("owner/9"))["state"], "READY")
        self.assertEqual(json.loads(self.book.inspect_record("other/9"))["state"], "BLOCKED")

    def test_wrap_and_exact_limit(self):
        plan = ["1001", "1100", "0110", "0011"]
        faults = c.audit(plan, 1)
        self.assertEqual(len(faults), 16)
        self.assertEqual(sum(f["wraps"] for f in faults), 4)
        self.assertEqual(c.audit(plan, 2), [])
