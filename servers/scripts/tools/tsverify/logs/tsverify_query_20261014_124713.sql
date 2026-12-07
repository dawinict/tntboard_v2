SELECT 'DATA_CHK', 'mondb.tdatatr', 'tblTobe|idxTobe', count(*), IFNULL(sum(tblTobe), 0), IFNULL(sum(idxTobe), 0) FROM mondb.tdatatr;
