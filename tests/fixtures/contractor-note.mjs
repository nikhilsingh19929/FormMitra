// Financial structure from the supplied photograph. Descriptions below come from
// the existing screenshot's OCR, not a verified handwriting transcription.
// Customer/header strings are synthetic probes; no customer identity is inferred.
export const example = () => ({
  kind: 'table', sourceDocKey: 'handwritten-99000',
  header: { invocation: 'श्री गणेशाय नमः', title: '', subtitle: 'Original header line', date: '11-12-26',
    customerName: 'Original customer — ग्राहक', customerAddress: 'Original address', customerPhone: '' },
  rows: [
    { id:'wardrobe',sr:1,item:'Children wardrobe cupboard',measure:`7\'-0"x6\'-0"`,qty:null,rateMin:null,amount:71000 },
    { id:'tempo',sr:2,item:'Tempo and loading - unloading charge below\n6 pcs drawer',qty:6,rateMin:null,amount:3000 },
    { id:'tiles',sr:1,section:'Flooring tiles dining area and -',item:'Tiles removal hotel S cutting with ivory color with sand cement and - old tiles demolition with debris throwing',qty:null,rateMin:null,amount:25000 },
  ], footer:{phone:'',grandTotal:99000},docBlocks:[],
});
