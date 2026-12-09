#!/usr/bin/env python3
"""Export the DECODER of a trained RAVE (v2 family, variational / wasserstein) to ONNX for the browser sketch.

    python tools/rave_decoder_to_onnx.py --run /path/to/training_run [--fidelity 0.95 | --latent_size 8] [--out model.onnx]

Takes the same training-run folder as RAVE's own `rave export` (config.gin + checkpoints), replaces the cached
convolutions with plain ones the way rave/scripts/export_onnx.py does, and exports a module whose contract is
    latent [1, latent_size, T]  ->  audio [1, n_channels, T * ratio]
latent_size is the number of leading PCA components (the same "fidelity" rule as the .ts export: the remaining
components are filled with Gaussian noise inside the graph, as ScriptedRAVE.pre_process_latent does). Writes
model.onnx and model.json (latent_size, ratio, sr, channels, range). Needs: acids-rave, torch, onnx.
The decoder's optional noise synthesizer (configs with noise.gin, e.g. v2_small) is dropped unless --keep_noise, because its
FFT filtering has no ONNX export. The browser runs the graph block by block without cached-conv state, so expect small discontinuities at block
edges with models that were trained non-causally; `--causal` models export cleanest.
"""
import argparse, json, math, os
import numpy as np
import torch, torch.nn as nn, torch.nn.functional as F

torch.set_grad_enabled(False)
import cached_conv as cc
import gin
import rave


def plain_convs(model: nn.Module):
    for name, child in model.named_children():
        if isinstance(child, cc.convs.Conv1d):
            conv = nn.Conv1d(child.in_channels, child.out_channels, child.kernel_size, child.stride, child._pad[0], child.dilation, child.groups, child.bias is not None)
            conv.weight.data.copy_(child.weight.data)
            if conv.bias is not None: conv.bias.data.copy_(child.bias.data)
            setattr(model, name, conv)
        elif isinstance(child, cc.convs.ConvTranspose1d):
            conv = nn.ConvTranspose1d(child.in_channels, child.out_channels, child.kernel_size, child.stride, child.padding, child.output_padding, child.groups, child.bias is not None, child.dilation, child.padding_mode)
            conv.weight.data.copy_(child.weight.data)
            if conv.bias is not None: conv.bias.data.copy_(child.bias.data)
            setattr(model, name, conv)
        else:
            plain_convs(child)


def generator_forward(self, x):
    """rave.blocks.Generator.forward with the noise branch cropped to the waveform branch: with plain (uncached)
    convolutions the two branches can differ by a few samples, which the cached version never sees."""
    x = self.net(x)
    noise = 0.
    if self.noise_module is not None:
        noise = self.noise_module(x)
        x = self.waveform_module(x)
        n = min(noise.shape[-1], x.shape[-1])
        noise = noise[..., :n]; x = x[..., :n]
    if self.amplitude_modulation:
        x, amplitude = x.split(x.shape[1] // 2, 1)
        x = x * torch.sigmoid(amplitude)
    x = x + noise
    return torch.tanh(x)


def generator_forward_no_noise(self, x):
    """Same generator with the noise synthesizer silenced: its FFT filtering has no ONNX form."""
    x = self.net(x)
    if self.noise_module is not None:
        x = self.waveform_module(x)
    if self.amplitude_modulation:
        x, amplitude = x.split(x.shape[1] // 2, 1)
        x = x * torch.sigmoid(amplitude)
    return torch.tanh(x)


class Decoder(nn.Module):
    """latent (PCA-truncated) -> full latent -> RAVE decoder -> PQMF inverse -> audio"""
    def __init__(self, model: rave.RAVE, latent_size: int):
        super().__init__()
        self.model = model
        self.latent_size = latent_size
        self.full = model.latent_size
        self.variational = isinstance(model.encoder, rave.blocks.VariationalEncoder)
        self.register_buffer('pca_T', model.latent_pca.T.unsqueeze(-1).clone())  # [full, full, 1]
        self.register_buffer('mean', model.latent_mean.clone())

    def forward(self, z):
        if self.variational:
            noise = torch.randn(z.shape[0], self.full - z.shape[1], z.shape[-1]).type_as(z)
            z = torch.cat([z, noise], 1)
            z = F.conv1d(z, self.pca_T) + self.mean.unsqueeze(-1)
        else:  # wasserstein: latent is used as-is, plus optional noise augmentation
            na = getattr(self.model.encoder, 'noise_augmentation', 0)
            if na: z = torch.cat([z, torch.randn(z.shape[0], na, z.shape[-1]).type_as(z)], 1)
        y = self.model.decoder(z)
        if self.model.pqmf is not None:
            y = y.reshape(y.shape[0] * self.model.n_channels, -1, y.shape[-1])
            y = self.model.pqmf.inverse(y)
            y = y.reshape(1, self.model.n_channels, -1)
        return y


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--run', required=True, help='RAVE training run folder (has config.gin and checkpoints)')
    ap.add_argument('--fidelity', type=float, default=0.95, help='explained variance kept (sets latent_size, power of two)')
    ap.add_argument('--latent_size', type=int, default=None, help='override: number of latent dimensions exposed')
    ap.add_argument('--out', default=None)
    ap.add_argument('--opset', type=int, default=17)
    ap.add_argument('--keep_noise', action='store_true', help='keep the decoder\'s noise synthesizer (uses FFT ops ONNX cannot express; export then fails on most torch versions)')
    ap.add_argument('--dynamo', action='store_true', help='use the torch.export-based exporter (default: the TorchScript tracer, which copes with RAVE\'s noise generator)')
    ap.add_argument('--range', type=float, default=3.0, help='latent range the sketch maps outputs onto (PCA components are ~N(0,1); 3 covers most of it)')
    a = ap.parse_args()

    gin.parse_config_file(os.path.join(a.run, 'config.gin'))
    ckpt = rave.core.search_for_run(a.run)
    print('checkpoint:', ckpt)
    model = rave.RAVE()
    model.load_state_dict(torch.load(ckpt, map_location='cpu')['state_dict'])
    model.eval()
    for m in model.modules():
        if hasattr(m, 'weight_g'): nn.utils.remove_weight_norm(m)
    plain_convs(model)
    if getattr(model.decoder, 'noise_module', None) is not None:
        if a.keep_noise:
            type(model.decoder).forward = generator_forward
        else:
            print('note: dropping the decoder noise synthesizer (its FFT filtering has no ONNX form); the waveform branch alone is exported. '
                  'Models trained without noise.gin are unaffected.')
            type(model.decoder).forward = generator_forward_no_noise

    if a.latent_size: latent_size = a.latent_size
    elif isinstance(model.encoder, rave.blocks.VariationalEncoder):
        latent_size = max(int(np.argmax(model.fidelity.numpy() > a.fidelity)), 1)
        latent_size = 2 ** math.ceil(math.log2(latent_size))
    else:
        latent_size = model.latent_size
    latent_size = min(latent_size, model.latent_size)

    dec = Decoder(model, latent_size).eval()
    # ratio: samples per latent frame
    x = torch.zeros(1, model.n_channels, 2 ** 14)
    z = model.encode(x)
    ratio = x.shape[-1] // z.shape[-1]
    T = 4
    y = dec(torch.randn(1, latent_size, T))
    print('latent_size', latent_size, 'ratio', ratio, 'sr', model.sr, 'channels', model.n_channels, 'test output', tuple(y.shape))

    out = a.out or os.path.join(a.run, os.path.basename(os.path.normpath(a.run)) + '_decoder.onnx')
    torch.onnx.export(dec, torch.randn(1, latent_size, T), out, export_params=True, opset_version=a.opset,
                      input_names=['latent'], output_names=['audio'],
                      dynamic_axes={'latent': {2: 'T'}, 'audio': {2: 'N'}}, do_constant_folding=True, dynamo=a.dynamo)
    meta = {'name': os.path.basename(out)[:-5], 'latent_size': latent_size, 'ratio': ratio, 'sr': int(model.sr), 'channels': int(model.n_channels), 'range': a.range,
            'note': 'RAVE decoder exported by wekinator-p5/tools/rave_decoder_to_onnx.py'}
    json.dump(meta, open(out[:-5] + '.json', 'w'), indent=1)
    print('wrote', out, 'and', out[:-5] + '.json', os.path.getsize(out) // 1024, 'KB')
    try:
        import onnxruntime as ort
        s = ort.InferenceSession(out, providers=['CPUExecutionProvider'])
        yy = s.run(None, {'latent': np.random.randn(1, latent_size, T).astype(np.float32)})[0]
        print('onnxruntime check: output', yy.shape, 'expected', (1, model.n_channels, T * ratio))
    except ImportError:
        print('(install onnxruntime to self-check the export)')


if __name__ == '__main__':
    main()
