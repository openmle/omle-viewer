import { aggregation } from './aggregation.ts';
import { components, kernelProjection } from './components.ts';
import { hashing } from './hash.ts';
import { imputation, indicators } from './indicators.ts';
import { continuous, normalizer, power, splines } from './scaling.ts';
import { embeddings, tokenSequence } from './text.ts';
import { unavailable, type Context, type Report } from './report.ts';

export function operatorReport(ctx: Context): Report {
  switch (ctx.node.op) {
    case 'Normalizer': return normalizer(ctx);
    case 'PowerTransformer': return power(ctx);
    case 'SplineTransformer': return splines(ctx);
    case 'NormContinuous': return continuous(ctx);
    case 'LabelBinarizer': case 'MultiLabelBinarizer': case 'MissingIndicator': return indicators(ctx);
    case 'KNNImputer': return imputation(ctx);
    case 'KernelPCA': return kernelProjection(ctx);
    case 'FastICA': case 'FactorAnalysis': case 'NMF': case 'LatentDirichletAllocation': return components(ctx);
    case 'Tokenizer': case 'RegexTokenizer': case 'StopWordsRemover': case 'NGram': return tokenSequence(ctx);
    case 'FeatureHasher': case 'HashingVectorizer': return hashing(ctx);
    case 'Word2Vec': return embeddings(ctx);
    case 'WeightedSum': case 'WeightedAverage': case 'WeightedMedian': case 'MajorityVote':
    case 'WeightedMajorityVote': case 'SAMMEVote': case 'SoftVote': return aggregation(ctx);
    default: return unavailable('No viewer available for this operator.');
  }
}
