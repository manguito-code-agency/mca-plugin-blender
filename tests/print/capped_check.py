import os
import runpy
import sys

SCRIPTS = os.path.join(os.path.dirname(__file__), "../../skills/print/scripts")
sys.path.insert(0, SCRIPTS)

import _gaps

_gaps.PAIR_LIMIT = 1
runpy.run_path(os.path.join(SCRIPTS, "print_check.py"), run_name="__main__")
