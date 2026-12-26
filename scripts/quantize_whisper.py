"""Dev-machine only: int8 dynamic quantization of one exported Whisper graph.
usage: quantize_whisper.py <in.onnx> <out.onnx>"""
import sys, onnx
from onnxruntime.quantization import quantize_dynamic, QuantType
quantize_dynamic(sys.argv[1], sys.argv[2], weight_type=QuantType.QInt8,
                 op_types_to_quantize=["MatMul", "Gemm", "Gather"],
                 extra_options={"EnableSubgraph": True, "MatMulConstBOnly": True})
print("ok", sys.argv[2])
